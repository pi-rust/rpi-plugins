"""Project the compatibility fields from packaged manifests without changing the v1 catalog."""
import ipaddress
import json
from pathlib import Path
import re
import tarfile

from release_tags import PLUGIN_ID, STABLE_VERSION

INDEX = "plugin-dependencies.json"
MAX_MANIFEST_BYTES = 64 * 1024
MAX_ARCHIVE_BYTES = 32 * 1024 * 1024
MAX_ENTRIES = 512
MAX_SCRIPT_BYTES = 256 * 1024
DEVICE_ENTRY = 'background/main.js'
PROJECT_ENTRY = 'background/project.js'

# work-plugin-api/background.rs and work-component-api SESSION/PROJECT_OPERATIONS.
# Keep an explicit allowlist so a new panel capability never implicitly grants worker access.
DEVICE_PERMISSIONS = frozenset('''
    background.hooks.observe background.hooks.intercept background.hooks.transform
    background.tools.provide background.services.provide background.services.call
    background.events.enqueue background.events.receive background.events.publish
    background.events.subscribe
'''.split())
HOST_PERMISSIONS = frozenset('background.host.' + op for op in '''
    setUiItems patchUiItems removeUiItems clearUiItems observeLifecycle observeCorrelated receiveUiAction
    files.list files.read files.search files.save git.status git.diff git.history
    tasks.run tasks.status schedules.summary network.get agent.run
    tools.list tools.call tools.cancel tools.status models.list models.stream models.read models.cancel
    secrets.request secrets.use secrets.revoke config.schema config.get config.set config.reset
    state.get state.set state.transaction checkpoints.save checkpoints.restore
    jobs.retry jobs.pause jobs.progress jobs.archive jobs.delete jobs.prune jobs.subscribe
    jobs.create jobs.list jobs.get jobs.cancel jobs.resume
    workspaces.create workspaces.list workspaces.inspect workspaces.diff workspaces.apply
    workspaces.merge workspaces.session workspaces.remove
    sessions.list sessions.get sessions.attach sessions.resume sessions.fork sessions.history
    sessions.configure sessions.archive sessions.acquire sessions.releaseControl sessions.create
    sessions.release sessions.observe sessions.resources resources.list resources.resolve resources.apply
    sessions.send sessions.steer sessions.followUp sessions.stop events.subscribe events.files events.git
    events.turns events.compaction events.tools events.assistant events.unsubscribe
'''.split())


def unique_fields(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError('Duplicate manifest field')
    return result


def valid_domain(name):
    if (len(name) > 253 or '.' not in name
            or any(not re.fullmatch(r'[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?', label) for label in name.split('.'))):
        return False
    try:
        ipaddress.ip_address(name)
    except ValueError:
        return True
    return False


def valid_tool(name):
    return name not in ('.', '..') and re.fullmatch(r'[A-Za-z0-9_.-]{1,96}', name)


def require_limit(limits, field, valid):
    items = limits.get(field) if isinstance(limits, dict) else None
    if (not isinstance(items, list) or not 1 <= len(items) <= 32
            or not all(isinstance(item, str) and valid(item) for item in items) or len(set(items)) != len(items)):
        raise ValueError(f'Worker permission requires explicit limits.{field}')


def background_metadata(manifest):
    if 'background' not in manifest:
        return None
    worker = manifest['background']
    if (type(manifest.get('schemaVersion')) is not int or manifest['schemaVersion'] != 2 or not isinstance(worker, dict)
            or set(worker) != {'activation', 'permissions'}
            or worker['activation'] not in ('startup', 'onDemand', 'project')):
        raise ValueError('Expected schema v2 background with activation and permissions')
    names = worker['permissions']
    if (not isinstance(names, list) or not 1 <= len(names) <= 32 or not all(isinstance(p, str) for p in names)
            or len(set(names)) != len(names) or 'background.run' not in names):
        raise ValueError('Expected up to 32 distinct background permissions including background.run')
    grants = set(names) - {'background.run'}
    if worker['activation'] == 'project' and (not grants or not grants <= HOST_PERMISSIONS):
        raise ValueError('Project workers require only background.run and explicit host actions')
    for name in grants - HOST_PERMISSIONS - DEVICE_PERMISSIONS:
        peer = name.removeprefix('background.connect.')
        if peer == name or peer == manifest['id'] or len(peer) > 64 or not re.fullmatch(PLUGIN_ID, peer):
            raise ValueError(f'Invalid background permission: {name}')
    if (grants & {'background.hooks.intercept', 'background.hooks.transform'}
            and 'background.hooks.observe' not in grants):
        raise ValueError('Hook changes require background.hooks.observe')
    if 'background.host.tools.call' in grants:
        require_limit(manifest.get('limits'), 'directTools', valid_tool)
    if any(name.startswith('background.host.secrets.') for name in grants):
        require_limit(manifest.get('limits'), 'domains', valid_domain)
    return {'activation': worker['activation'], 'permissions': sorted(names)}


def background_entries(worker):
    entries = set()
    if worker:
        if worker['activation'] != 'project':
            entries.add(DEVICE_ENTRY)
        if HOST_PERMISSIONS.intersection(worker['permissions']):
            entries.add(PROJECT_ENTRY)
    return entries


def check_script(name, data):
    if not 0 < len(data) <= MAX_SCRIPT_BYTES or b'\x00' in data or not data.decode('utf-8').strip():
        raise ValueError(f'Expected nonblank UTF-8 script up to 256 KiB: {name}')


def requirement(value, field):
    # The host uses semver::VersionReq for matching. Catch missing and malformed
    # author inputs here, before publishing an archive to the catalog.
    number = r"(?:0|[1-9][0-9]*)"
    part = rf"(?:{number}|[xX*])"
    comparator = rf"(?:[~^=]|[<>]=?)? *{number}(?:\.{part}(?:\.{part})?)?(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?"
    if (not isinstance(value, str) or len(value) > 128 or not value.isprintable()
            or any(not re.fullmatch(comparator, item.strip()) for item in value.split(','))):
        raise ValueError(f"Expected a version requirement for {field}")


def compatibility(manifest, panel=None):
    engines = manifest.get('engines')
    if not isinstance(engines, dict) or set(engines) != {'work'}:
        raise ValueError('Expected engines.work')
    requirement(engines['work'], 'engines.work')
    dependencies = manifest.get('dependencies', [])
    if (not isinstance(dependencies, list) or len(dependencies) > 16
            or (dependencies and manifest['schemaVersion'] != 2)):
        raise ValueError('Expected up to 16 dependencies in schema v2')
    seen = set()
    for item in dependencies:
        if (not isinstance(item, dict) or set(item) - {'kind', 'name', 'version', 'sha256', 'bundle'}
                or item.get('kind') not in ('extension', 'package', 'skill')):
            raise ValueError('Invalid dependency kind or fields')
        if 'bundle' in item and item['kind'] != 'skill':
            raise ValueError('Only a skill can specify a dependency bundle')
        for field in ('name', 'bundle') if 'bundle' in item else ('name',):
            name = item.get(field)
            if not isinstance(name, str) or not re.fullmatch(r'[A-Za-z0-9_][A-Za-z0-9._-]{0,95}(?<!\.)', name):
                raise ValueError(f'Invalid dependency {field}')
        key = item['kind'], item['name'].lower()
        if key in seen:
            raise ValueError(f"Duplicate dependency {item['name']}")
        seen.add(key)
        requirement(item.get('version'), item['name'])
        if 'sha256' in item and not (isinstance(item['sha256'], str) and re.fullmatch('[0-9a-f]{64}', item['sha256'])):
            raise ValueError('Invalid dependency SHA-256')
    if not re.fullmatch(rf'{STABLE_VERSION}(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?', manifest['version']):
        raise ValueError('Invalid plugin version')
    worker = background_metadata(manifest)
    entries = background_entries(worker)
    for item in manifest.get('contributions', []):
        action = item.get('action')
        if isinstance(action, dict) and action.get('type') == 'runWorker':
            if (item.get('scope') not in ('project', 'session') or not worker
                    or 'background.host.receiveUiAction' not in worker['permissions']):
                raise ValueError('runWorker requires a project/session entry and background.host.receiveUiAction')
    actions = (panel or {}).get('actions', {})
    if not isinstance(actions, dict):
        raise ValueError('Expected a panel action map')
    for action in actions.values():
        name = action.get('capability') if isinstance(action, dict) else None
        if not isinstance(name, str) or not name:
            raise ValueError('Expected a panel capability')
        if name.startswith('background.') or name == 'desktop.receiveUiAction':
            raise ValueError('Worker permissions cannot be declared as panel capabilities')
        if name.startswith('desktop.runtime.'):
            control = name.removeprefix('desktop.runtime.')
            if control in ('bindProject', 'unbindProject', 'projectStatus'):
                required = PROJECT_ENTRY
            elif control in ('start', 'stop', 'reload', 'metrics', 'status', 'logs', 'message'):
                required = DEVICE_ENTRY
            else:
                raise ValueError(f'Unknown worker control: {name}')
            if required not in entries or action.get('localOnly') is not True:
                raise ValueError(f'{name} requires localOnly and {required}')
    result = {
        'id': manifest['id'], 'version': manifest['version'], 'engines': engines,
        'dependencies': dependencies,
        'resources': [{key: resource[key] for key in ('kind', 'name', 'version')}
                      for resource in manifest.get('resources', [])],
        'panelCapabilities': sorted({action['capability'] for action in actions.values()}),
    }
    if worker:
        result['background'] = worker
    return result


def dependency_index(entries, tag=None):
    result = {'schemaVersion': 1, 'plugins': sorted(entries, key=lambda item: item['id'])}
    if tag:
        result['releaseTag'] = tag
    return (json.dumps(result, ensure_ascii=False, indent=2) + '\n').encode()


def check_paths(files, directories=()):
    parents = set()
    spelling = {}
    for name in files:
        parts = name.split('/')
        if len(name) > 160 or len(parts) > 12:
            raise ValueError(f'Invalid archive path: {name}')
        for i, part in enumerate(parts, 1):
            if (not re.fullmatch(r'[A-Za-z0-9_-][A-Za-z0-9._-]{0,95}(?<!\.)', part)
                    or re.fullmatch(r'CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9]', part.split('.')[0].upper())):
                raise ValueError(f'Invalid archive path: {name}')
            path = '/'.join(parts[:i])
            if spelling.setdefault(path.lower(), path) != path:
                raise ValueError(f'Case collision in archive: {name}')
            if i < len(parts):
                parents.add(path)
    if parents.intersection(files) or not parents.issuperset(directories):
        raise ValueError('File/directory collision or empty directory in archive')


def from_archive(archive, *, missing_index=False):
    archive = Path(archive)
    if archive.is_symlink() or not archive.is_file():
        raise ValueError('Expected a regular plugin archive')
    size = archive.stat().st_size
    if not 0 < size <= MAX_ARCHIVE_BYTES or size % tarfile.BLOCKSIZE:
        raise ValueError('Expected uncompressed plugin TAR up to 32 MiB')
    files, directories, scripts, manifests = set(), set(), set(), {}
    # Inspect raw ustar headers before tarfile can hide extension records or resolve links.
    with archive.open('rb') as stream:
        while True:
            header = stream.read(tarfile.BLOCKSIZE)
            if header == bytes(tarfile.BLOCKSIZE):
                tail = stream.read()
                if len(tail) < tarfile.BLOCKSIZE or any(tail):
                    raise ValueError('Invalid TAR end marker or trailing data')
                break
            if header[257:265] != tarfile.POSIX_MAGIC:
                raise ValueError('Expected a POSIX ustar header')
            try:
                entry = tarfile.TarInfo.frombuf(header, 'ascii', 'strict')
            except tarfile.HeaderError as error:
                raise ValueError('Invalid TAR header') from error
            name = entry.name
            if name in files or name in directories or len(files) + len(directories) >= MAX_ENTRIES:
                raise ValueError(f'Duplicate or excessive TAR entries: {name}')
            if entry.isdir() and entry.size == 0:
                directories.add(name)
                continue
            if entry.type not in (tarfile.REGTYPE, tarfile.AREGTYPE) or not 0 <= entry.size <= MAX_ARCHIVE_BYTES:
                raise ValueError(f'Invalid TAR entry: {name}')
            files.add(name)
            start = stream.tell()
            if name in ('plugin.json', 'panels/component.json'):
                if not 0 < entry.size <= MAX_MANIFEST_BYTES:
                    raise ValueError(f'Invalid manifest {name}')
                manifests[name] = json.loads(stream.read(entry.size).decode('utf-8'), object_pairs_hook=unique_fields)
            elif name in (DEVICE_ENTRY, PROJECT_ENTRY):
                if entry.size > MAX_SCRIPT_BYTES:
                    raise ValueError(f'Oversized background script: {name}')
                check_script(name, stream.read(entry.size))
                scripts.add(name)
            elif not name.startswith(('resources/', 'panels/')):
                raise ValueError(f'Undeclared payload path: {name}')
            stream.seek(start + entry.size + (-entry.size % tarfile.BLOCKSIZE))
    check_paths(files, directories)
    manifest = manifests.get('plugin.json')
    if not isinstance(manifest, dict):
        raise ValueError('Missing or invalid plugin.json')
    if missing_index:
        # Historical releases can predate engines.work and the dependency index, never workers.
        if 'background' in manifest or scripts:
            raise ValueError('Missing plugin dependency index for background worker')
        return None
    result = compatibility(manifest, manifests.get('panels/component.json'))
    if scripts != background_entries(result.get('background')):
        raise ValueError('Missing or undeclared background scripts in archive')
    return result
