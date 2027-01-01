"""Offline release evidence for a workspace whose runtime is distributed separately."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import tempfile
import zipfile

from distribution import PLUGIN, require, verify
from build_runtime import KMP_BINARY, NODE_RELEASE, PLATFORM, REV, RUST_BINARY, language_packages
import java_tools
import dart_tools
import go_tools


def hashes(sha):
    return [{'alg':'SHA-256','content':sha}]


def properties(items):
    return [{'name':'workrpi:'+name,'value':str(value)} for name,value in items.items()]


def check_sdk(data, version, sha):
    # Both entry TARs currently have no directly declared resources. Any new
    # dependency or change to the SDK schema needs explicit review here.
    expected = {'bomFormat':'CycloneDX','specVersion':'1.5','version':1,
        'metadata':{'component':{'type':'application','bom-ref':'plugin','name':'idea-sidebar',
                                'version':version,'hashes':hashes(sha)},
                    'properties':properties({'coverage':'declared-direct-only'})},
        'components':[], 'dependencies':[{'ref':'plugin','dependsOn':[]}]}
    require(data==expected, 'Unexpected SDK report or mismatched entry TAR')


def npm_components(lock, read, names):
    packages=language_packages(lock)
    installed = set()
    for name in names:
        if name.startswith('tools/node_modules/'):
            path=name.removeprefix('tools/')
            match=re.fullmatch(r'(node_modules/(?:@[a-z0-9-]+/)?[a-z0-9-]+)/.+',path)
            require(match and path.count('node_modules/')==1, 'Unexpected nested package')
            installed.add(match[1])
    require(installed==set(packages), 'Installed npm packages differ from the release lock')
    for path in sorted(packages):
        meta=lock['packages'][path]
        name=path.removeprefix('node_modules/')
        package=json.loads(read('tools/'+path+'/package.json'))
        require(package.get('name')==name and package.get('version')==meta['version'] and
                package.get('license')==meta['license'], 'Packaged npm metadata mismatch')
        # npm integrity identifies the upstream tarball, not the adapted files.
        yield {'type':'library','bom-ref':'npm:'+name, 'name':name, 'version':meta['version'],
               'licenses':[{'license':{'id':meta['license']}}],
               'properties':properties({'npm-source-integrity':meta['integrity'],'directory':'tools/'+path})}


def tools(read, files):
    java=read('tools/java/release').decode()
    temurin=re.search(r'^IMPLEMENTOR_VERSION="Temurin-([0-9.+]+)"$',java,re.M)
    require(temurin is not None, 'Missing Temurin version')
    go=read('tools/go/VERSION').decode().splitlines()[0].removeprefix('go')
    dart=read('tools/dart/version').decode().strip()
    entries=[('openidea-server','0.1.64','openidea-server',None),
             ('node',NODE_RELEASE.split('-')[1].removeprefix('v'),'node',None),
             ('rust-analyzer','2026-12-28','rust-analyzer',RUST_BINARY),
             ('kmp-lsp','0.28.2','kmp-lsp',KMP_BINARY),
             ('java-analyzer','0.3.41','java/java-analyzer',java_tools.BINARY),
             ('Temurin modules',temurin[1],'java/lib/modules',java_tools.MODULES),
             ('Go',go,'go/bin/go',None),('gofmt',go,'go/bin/gofmt',None),
             ('gopls',go_tools.MODULE.split('@v')[1],'go/bin/gopls',go_tools.GOPLS),
             *[(Path(name).name,dart,'dart/'+name,sha) for name,sha in dart_tools.BINARIES.items()]]
    for name,version,path,pinned in entries:
        path='tools/'+path
        require(path in files and (not pinned or files[path]['sha256']==pinned), 'Tool missing or changed: '+path)
        yield {'type':'file','bom-ref':'tool:'+name,'name':name,'version':version,
               'hashes':hashes(files[path]['sha256']), 'properties':properties({'file':path})}


def inventory(verified):
    path=verified['bundle']
    files={}
    prefix=path.stem+'/runtime/'
    with path.open('rb') as source, zipfile.ZipFile(source) as archive:
        for item in sorted(archive.infolist(),key=lambda f:f.filename):
            if item.filename.startswith(prefix):
                with archive.open(item) as stream:
                    sha=hashlib.file_digest(stream,'sha256').hexdigest()
                files[item.filename[len(prefix):]]={'sha256':sha,'bytes':item.file_size}
        require(len(files)==verified['count'] and sum(f['bytes'] for f in files.values())==verified['size'],
                'Unexpected runtime file count or size')
        def read(name):
            require(name in files and files[name]['bytes']<=1024**2, 'Missing or oversized metadata')
            return archive.read(prefix+name)
        lock=json.loads((PLUGIN/'lsp/package-lock.json').read_text())
        components=[*tools(read,files),*npm_components(lock,read,files)]
        source.seek(0)
        require(hashlib.file_digest(source,'sha256').hexdigest()==verified['zip_sha'], 'ZIP changed during inventory')
    info=properties({'coverage':'selected-tools-and-installed-npm','platform':PLATFORM,'upstream-revision':REV,
                     'runtime-sha256':verified['runtime'],'local-zip-sha256':verified['zip_sha'],
                     'market-zip-sha256':verified['market_zip_sha']})
    root={'type':'application','bom-ref':'runtime','name':'idea-sidebar-runtime','version':verified['version']}
    return {'bomFormat':'CycloneDX','specVersion':'1.5','version':1,
            'metadata':{'component':root,'properties':info},'components':components},files


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist',type=Path,default=PLUGIN.parents[1]/'dist')
    parser.add_argument('--local',type=Path,required=True)
    parser.add_argument('--market',type=Path,required=True)
    parser.add_argument('--out',type=Path,required=True)
    args=parser.parse_args()
    verified=verify(args.dist)
    reports={}
    for name,path in [('local',args.local),('market',args.market)]:
        require(not path.is_symlink() and path.is_file() and path.stat().st_size<=65536, 'Invalid SDK report')
        data=json.loads(path.read_text())
        check_sdk(data,verified['version'],verified[name])
        reports[name+'.cdx.json']=data
    runtime,files=inventory(verified)
    reports['runtime.cdx.json']=runtime
    reports['files.json']={'runtimeSha256':verified['runtime'],'files':files}
    require(not args.out.exists() and not args.out.is_symlink(), 'Choose a new evidence directory')
    with tempfile.TemporaryDirectory(dir=args.out.parent) as temp:
        folder=Path(temp)/'inventory'
        folder.mkdir()
        for name,data in reports.items():
            dest=folder/name
            with dest.open('x',encoding='utf-8') as stream:
                json.dump(data,stream,indent=2,sort_keys=True)
                stream.write('\n')
            require(json.loads(dest.read_text())==data,'Inventory readback failed')
        folder.rename(args.out)
    print(len(files),'verified runtime files,',len(runtime['components']),'tools and libraries')


if __name__=='__main__':
    main()
