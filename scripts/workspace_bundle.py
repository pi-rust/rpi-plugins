"""Build and verify a platform ZIP without changing the version-1 TAR catalog."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import struct
import tarfile
import tempfile
import zipfile

from plugin_dependencies import MAX_ARCHIVE_BYTES, from_archive, unique_fields
from release_tags import plugin_release_tag

INDEX = 'plugin-workspaces.json'
DOCUMENTS = ('README.md', 'README.en.md', 'LICENSE', 'NOTICE', 'THIRD_PARTY_LICENSES.md')
MAX_ZIP = 512 * 1024**2
MAX_RUNTIME = 1024**3
MAX_FILES = 16384


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def regular(path, limit):
    info = path.lstat()
    require(stat.S_ISREG(info.st_mode) and info.st_size <= limit, 'Expected a bounded regular file')
    return info.st_size


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def binding(directory, tag):
    identity, version, _ = plugin_release_tag(tag)
    tar = directory / f'{identity}-{version}.tar'
    metadata = from_archive(tar)
    require(metadata['id'] == identity and metadata['version'] == version and
            'desktop.workspace.launch' in metadata['panelCapabilities'] and not metadata.get('background')
            and not metadata['resources'] and not metadata['dependencies'], 'Expected an independent workspace')
    with tarfile.open(tar, 'r:') as archive:
        component = json.load(archive.extractfile('panels/component.json'), object_pairs_hook=unique_fields)
        panels = component['panels']
        require(len(panels) == 1 and panels[0]['slot'] == 'inspector.tabs' and
                all(a.get('localOnly') is True for a in component['actions'].values()), 'Invalid workspace panel')
        entry = archive.getmember('panels/'+panels[0]['entry'])
        require(entry.isfile() and entry.size <= 65536, 'Invalid workspace descriptor')
        match = re.fullmatch(r'<script type="application/json">(.*?)</script>',
                             archive.extractfile(entry).read().decode().strip(), re.DOTALL)
        require(match, 'Expected a workspace descriptor')
        spec = json.loads(match[1], object_pairs_hook=unique_fields)
    require(re.fullmatch(r'(macos|linux|windows)-(aarch64|x86_64)', spec['platform']) and
            re.fullmatch('[0-9a-f]{64}', spec['sha256']), 'Invalid platform or runtime digest')
    name = f'{tar.stem}-workspace-{spec["platform"]}'
    return tar, name, spec


def valid_name(name):
    parts = name.split('/')
    return (len(name.encode()) <= 4096 and len(parts) <= 33 and not re.search(r'[\\:\x00-\x1f\x7f]', name)
            and all(part and len(part.encode()) <= 255 and not part.endswith(('.', ' ')) for part in parts))


def runtime_summary(archive, prefix):
    entries = sorted((item for item in archive.infolist() if item.filename.startswith(prefix)),
                     key=lambda item: item.filename.encode())
    size = sum(item.file_size for item in entries)
    require(0 < len(entries) <= MAX_FILES and 0 < size <= MAX_RUNTIME, 'Invalid runtime size')
    checksum = hashlib.sha256()
    seen = set()
    for item in entries:
        name = item.filename[len(prefix):]
        require(name.casefold() not in seen and valid_name(name) and stat.S_ISREG(item.external_attr >> 16),
                'Invalid runtime entry')
        seen.add(name.casefold())
        checksum.update(name.encode()+b'\0'+item.file_size.to_bytes(8, 'big'))
        with archive.open(item) as stream:
            while data := stream.read(1024*1024):
                checksum.update(data)
    return checksum.hexdigest(), len(entries), size


def blocks(path, entries):
    # Anchor blocks at large members so changes to headers do not shift every block.
    result = []
    with path.open('rb') as stream:
        for entry in sorted(entries, key=lambda item: item.header_offset):
            if entry.compress_size < 1024**2:
                continue
            stream.seek(entry.header_offset+26)
            name, extra = struct.unpack('<HH', stream.read(4))
            stream.seek(name+extra, 1)
            left = entry.compress_size
            while left and len(result) < 96:
                length = min(left, 4*1024**2)
                start = stream.tell()
                raw = stream.read(length)
                require(len(raw) == length, 'Short workspace block')
                result.append([start, length, hashlib.sha256(raw).hexdigest()])
                left -= length
    return result


def projection(directory, tag, path):
    tar, name, spec = binding(directory, tag)
    size = regular(path, MAX_ZIP)
    tar_sum = digest(tar)
    fixed = {tar.name:tar.read_bytes(), tar.name+'.sha256':f'{tar_sum}  {tar.name}\n'.encode(),
             'runtime.sha256':(spec['sha256']+'\n').encode()}
    with zipfile.ZipFile(path) as archive:
        root = name+'/'
        prefix = root+'runtime/'
        require(not archive.comment and len(archive.infolist()) <= MAX_FILES+16, 'Invalid ZIP layout')
        names = [item.filename for item in archive.infolist() if not item.filename.startswith(prefix)]
        require(sorted(names) == sorted(root+key for key in (*DOCUMENTS,*fixed)), 'Unexpected workspace files')
        for key in (*DOCUMENTS,*fixed):
            item = archive.getinfo(root+key)
            limit = MAX_ARCHIVE_BYTES if key == tar.name else 1024**2
            require(stat.S_ISREG(item.external_attr >> 16) and 0 < item.file_size <= limit, 'Invalid ZIP companion')
            data = archive.read(item)
            if key in fixed:
                require(data == fixed[key], 'Workspace ZIP does not match the release TAR')
        for required in ('server','web/index.html'):
            require(prefix+required in archive.NameToInfo, 'Incomplete runtime')
        runtime, count, total = runtime_summary(archive, prefix)
        require(runtime == spec['sha256'], 'Workspace runtime digest mismatch')
        ranges = blocks(path, [item for item in archive.infolist() if item.filename.startswith(prefix)])
    row = dict(platform=spec['platform'], file=name+'.zip', sha256=digest(path), size=size,
               tarSha256=tar_sum, runtimeSha256=runtime, runtimeFiles=count, runtimeBytes=total)
    if ranges:
        row['blocks'] = ranges
    return {'schemaVersion':1,'releaseTag':tag,'workspaces':[row]}


def verify(directory, tag):
    index = directory/INDEX
    regular(index, 16384)
    _, name, _ = binding(directory,tag)
    path = directory/(name+'.zip')
    actual = projection(directory,tag,path)
    raw = index.read_bytes()
    if raw != encode(actual):
        # Earlier indices contain no optional ranges. They require a full transfer.
        actual['workspaces'][0].pop('blocks', None)
        require(raw == encode(actual), 'Workspace index mismatch')
    checksum = actual['workspaces'][0]['sha256']
    sidecar = directory/(path.name+'.sha256')
    regular(sidecar, 512)
    require(sidecar.read_bytes() == f'{checksum}  {path.name}\n'.encode(), 'Workspace checksum mismatch')
    return {INDEX:digest(index), path.name:checksum, sidecar.name:digest(sidecar)}


def encode(value):
    return (json.dumps(value, indent=2)+'\n').encode()


def build(directory, tag, bundle):
    tar, name, _ = binding(directory,tag)
    runtime = bundle/'runtime'
    require(not bundle.is_symlink() and not runtime.is_symlink() and runtime.is_dir(), 'Invalid runtime directory')
    sources = {doc:bundle/doc for doc in DOCUMENTS}
    sources.update({tar.name:tar,tar.name+'.sha256':directory/(tar.name+'.sha256'),
                    'runtime.sha256':bundle/'runtime.sha256'})
    total = 0
    for path in runtime.rglob('*'):
        require(not path.is_symlink(), 'Unexpected runtime link')
        if path.is_dir():
            continue
        key = path.relative_to(runtime).as_posix()
        require(valid_name(key), 'Invalid runtime path')
        total += regular(path, MAX_RUNTIME)
        require(total <= MAX_RUNTIME and len(sources) < MAX_FILES+8, 'Excessive runtime')
        sources['runtime/'+key] = path
    with tempfile.TemporaryDirectory(dir=directory) as stage:
        path = Path(stage)/(name+'.zip')
        with zipfile.ZipFile(path, 'x', allowZip64=False) as archive:
            for key, source in sorted(sources.items()):
                if not key.startswith('runtime/'):
                    regular(source, MAX_ARCHIVE_BYTES if key == tar.name else 1024**2)
                info = zipfile.ZipInfo(name+'/'+key)
                info.create_system = 3
                info.external_attr = (stat.S_IFREG | (0o755 if key == 'runtime/server' else 0o644)) << 16
                info.compress_type = zipfile.ZIP_DEFLATED
                with source.open('rb') as inp, archive.open(info, 'w') as out:
                    shutil.copyfileobj(inp,out,1024**2)
        result = projection(directory,tag,path)
        checksum = result['workspaces'][0]['sha256']
        sidecar = Path(stage)/(path.name+'.sha256')
        sidecar.write_bytes(f'{checksum}  {path.name}\n'.encode())
        index = Path(stage)/INDEX
        index.write_bytes(encode(result))
        # Publish the index last. Never overwrite an existing release artifact.
        created = []
        try:
            for item in (path,sidecar,index):
                os.link(item,directory/item.name)
                created.append(item)
            return verify(directory,tag)
        except BaseException:
            for item in reversed(created):
                dest = directory/item.name
                if dest.exists() and dest.samefile(item):
                    dest.unlink()
            raise


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('tag')
    parser.add_argument('--assets', type=Path, required=True)
    parser.add_argument('--bundle', type=Path)
    args = parser.parse_args()
    if args.bundle:
        from release import verify_index
        verify_index(args.assets,args.tag)
        build(args.assets,args.tag,args.bundle)
    print(json.dumps(verify(args.assets,args.tag), indent=2))
