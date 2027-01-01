"""Offline verification of official OpenIDEA v0.1.64 server assets, before execution."""
import argparse
import gzip
import hashlib
import io
from pathlib import Path
import stat
import struct

# https://github.com/l0ng-ai/openidea/releases/tag/v0.1.64
# Size and SHA-256 refer to the release .gz, not a desktop installer.
ASSETS = {
    'linux-aarch64': (83905119, 'b51c841ef77c0dc78fa50a64eb803273b2539e8bdb0dd44fd59de6e087c44189'),
    'linux-x86_64': (89790054, '89f368404854c225412200f6acdcdaafa63a379934c5dd1158b3d86f30d5873f'),
    'windows-aarch64': (81526538, '34fe16cd3c5d4d323b85e54948cef686ff1ae8cf145713191129bc45fe25a166'),
    'windows-x86_64': (88791962, 'e6f8a36a5a98befda6bf33aa01afb1093f85c3b59b26fa23e7bee8a14ee98d14'),
}
MAX_BINARY = 512 * 1024 * 1024


def check_header(data, target):
    if target not in ASSETS:
        raise ValueError('Unsupported server target')
    if target.startswith('linux-'):
        machine = 183 if target.endswith('-aarch64') else 62
        if (len(data) >= 64 and data[:7] == b'\x7fELF\x02\x01\x01' and
                struct.unpack_from('<HH', data, 16) in ((2, machine), (3, machine))):
            return
    elif len(data) >= 64 and data[:2] == b'MZ':
        offset, = struct.unpack_from('<I', data, 60)
        machine = 0xaa64 if target.endswith('-aarch64') else 0x8664
        if (64 <= offset <= len(data) - 26 and data[offset:offset+4] == b'PE\0\0' and
                struct.unpack_from('<H', data, offset + 4)[0] == machine and
                struct.unpack_from('<H', data, offset + 24)[0] == 0x20b):
            return
    raise ValueError('Wrong executable format or architecture')


def verify(directory, target):
    size, expected = ASSETS[target]
    path = directory / f'openidea-server-{target}.gz'
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_size != size:
        raise ValueError('Invalid server archive type or length')
    with path.open('rb') as stream:
        raw = stream.read(size + 1)
    if len(raw) != size or hashlib.sha256(raw).hexdigest() != expected:
        raise ValueError('Server archive digest mismatch')
    # The in-memory, digest-pinned bytes are the same bytes passed to the test.
    with gzip.GzipFile(fileobj=io.BytesIO(raw)) as archive:
        header = archive.read(65536)
        check_header(header, target)
        length = len(header)
        while block := archive.read(1024 * 1024):
            length += len(block)
            if length > MAX_BINARY:
                raise ValueError('Server binary exceeds staging limit')
    return raw


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path)
    parser.add_argument('--target', choices=ASSETS)
    args = parser.parse_args()
    for platform in ([args.target] if args.target else ASSETS):
        verify(args.directory, platform)
        print(platform, 'verified compressed digest, length, gzip integrity and architecture')
