"""Release metadata tests use only synthetic SDK reports and ZIP files."""
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import inventory


class Inventory(unittest.TestCase):
    def test_sdk_report_requires_exact_tar_identity_and_declared_coverage(self):
        digest = '1'*64
        report = {'bomFormat':'CycloneDX', 'specVersion':'1.5', 'version':1,
                  'metadata':{'component':{'type':'application','bom-ref':'plugin','name':'idea-sidebar',
                              'version':'0.1.0','hashes':[{'alg':'SHA-256','content':digest}]},
                              'properties':[{'name':'workrpi:coverage','value':'declared-direct-only'}]},
                  'components':[], 'dependencies':[{'ref':'plugin','dependsOn':[]}]}
        inventory.check_sdk(report, '0.1.0', digest)
        for version, sha in [('0.1.1',digest), ('0.1.0','2'*64)]:
            with self.assertRaisesRegex(ValueError,'SDK report'):
                inventory.check_sdk(report, version, sha)
        for field, data in [('components',[{'name':'foreign'}]),('dependencies',[]),('extra','private')]:
            with self.assertRaisesRegex(ValueError,'SDK report'):
                inventory.check_sdk({**report,field:data}, '0.1.0', digest)

    def test_npm_reports_only_present_locked_packages_with_matching_metadata(self):
        root = 'node_modules/@scope/example'
        path = 'tools/'+root+'/package.json'
        meta = {'version':'1.2.3','license':'MIT','resolved':'https://registry.npmjs.org/demo',
                'integrity':'sha512-'+'A'*86+'=='}
        lock = {'packages':{root:meta,'node_modules/optional':dict(meta,optional=True)}}
        record = {'name':'@scope/example','version':'1.2.3','license':'MIT'}
        def collect(names, **changes):
            def read(name):
                self.assertEqual(name,path)
                return json.dumps({**record,**changes})
            return list(inventory.npm_components(lock,read,names))
        item, = collect([path])
        self.assertEqual(item['name'],record['name'])
        self.assertNotIn('hashes',item)
        self.assertEqual(item['properties'][0]['value'],meta['integrity'])
        for names in [[],[path,'tools/node_modules/optional/package.json'],
                      [path,'tools/'+root+'/node_modules/surprise/package.json']]:
            with self.assertRaises(ValueError):
                collect(names)
        for changes in [{'version':'1.2.4'},{'name':'other'},{'license':'unknown'}]:
            with self.assertRaisesRegex(ValueError,'metadata mismatch'):
                collect([path],**changes)

    def test_inventory_checks_count_bytes_and_digest_against_verified_zip(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/'sample.zip'
            with zipfile.ZipFile(path,'x') as archive:
                archive.writestr('sample/runtime/web/index.html', b'sample')
                archive.writestr('sample/README.md', b'outside')
            record = dict(version='0.1.0',bundle=path,zip_sha=hashlib.sha256(path.read_bytes()).hexdigest(),
                          market_zip_sha='1'*64, runtime='2'*64, count=1,size=6)
            with patch.object(inventory,'tools',return_value=[]), patch.object(inventory,'npm_components',return_value=[]):
                _, files = inventory.inventory(record)
                self.assertEqual(files,{'web/index.html':{'bytes':6,'sha256':hashlib.sha256(b'sample').hexdigest()}})
                for change in [dict(count=2),dict(size=5),dict(zip_sha='3'*64)]:
                    with self.assertRaises(ValueError):
                        inventory.inventory({**record,**change})


if __name__ == '__main__':
    unittest.main()
