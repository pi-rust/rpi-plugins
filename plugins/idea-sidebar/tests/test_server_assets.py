"""No network, containers or executable files are needed for these tests."""
import gzip
import hashlib
from pathlib import Path
import struct
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server_assets as assets


def header(target):
    data = bytearray(256)
    arm = target.endswith('-aarch64')
    if target.startswith('linux-'):
        data[:7] = b'\x7fELF\x02\x01\x01'
        struct.pack_into('<HH', data, 16, 2, 183 if arm else 62)
    else:
        data[:2] = b'MZ'
        struct.pack_into('<I', data, 60, 128)
        data[128:132] = b'PE\0\0'
        struct.pack_into('<H', data, 132, 0xaa64 if arm else 0x8664)
        struct.pack_into('<H', data, 152, 0x20b)
    return bytes(data)


class ServerAssets(unittest.TestCase):
    def test_only_the_selected_platform_and_architecture_are_accepted(self):
        self.assertEqual(len(assets.ASSETS), 4)
        for target in assets.ASSETS:
            body = header(target)
            assets.check_header(body, target)
            for other in assets.ASSETS.keys() - {target}:
                with self.subTest(target=target, other=other), self.assertRaises(ValueError):
                    assets.check_header(body, other)
            with self.assertRaises(ValueError):
                assets.check_header(body[:63], target)

    def test_bad_header_and_32_bit_are_rejected(self):
        for target in assets.ASSETS:
            body = bytearray(header(target))
            body[4 if target.startswith('linux') else 153] = 1
            with self.assertRaises(ValueError):
                assets.check_header(body, target)
        body = bytearray(header('windows-x86_64'))
        struct.pack_into('<I', body, 60, 0xffffffff)
        with self.assertRaises(ValueError):
            assets.check_header(body, 'windows-x86_64')

    def test_archive_checks_integrity_and_does_not_follow_links(self):
        target = 'linux-aarch64'
        data = gzip.compress(header(target))
        with tempfile.TemporaryDirectory() as temp, patch.dict(assets.ASSETS, {target:(len(data),hashlib.sha256(data).hexdigest())}):
            root = Path(temp)
            file = root / f'openidea-server-{target}.gz'
            file.write_bytes(data)
            self.assertEqual(assets.verify(root, target), data)
            for damaged in (data[:-1],data[:-1]+bytes([data[-1]^1])):
                file.write_bytes(damaged)
                with self.assertRaises(ValueError):
                    assets.verify(root, target)
            file.unlink()
            (root/'original').write_bytes(data)
            file.symlink_to('original')
            with self.assertRaises(ValueError):
                assets.verify(root, target)


if __name__ == '__main__':
    unittest.main()
