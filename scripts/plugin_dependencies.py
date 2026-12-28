"""Project the compatibility fields from packaged manifests without changing the v1 catalog."""
import json
import re
import tarfile

from release_tags import STABLE_VERSION

INDEX = "plugin-dependencies.json"
MAX_MANIFEST_BYTES = 64 * 1024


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
    actions = (panel or {}).get('actions', {})
    return {
        'id': manifest['id'], 'version': manifest['version'], 'engines': engines,
        'dependencies': dependencies,
        'resources': [{key: resource[key] for key in ('kind', 'name', 'version')}
                      for resource in manifest.get('resources', [])],
        'panelCapabilities': sorted({action['capability'] for action in actions.values()}),
    }


def dependency_index(entries, tag=None):
    result = {'schemaVersion': 1, 'plugins': sorted(entries, key=lambda item: item['id'])}
    if tag:
        result['releaseTag'] = tag
    return (json.dumps(result, ensure_ascii=False, indent=2) + '\n').encode()


def from_archive(archive):
    with tarfile.open(archive, 'r:') as tar:
        def read_manifest(name):
            entry = tar.getmember(name)
            if not entry.isfile() or not 0 < entry.size <= MAX_MANIFEST_BYTES:
                raise ValueError(f'Invalid manifest {name}')
            return json.load(tar.extractfile(entry))

        panel_path = 'panels/component.json'
        panel = read_manifest(panel_path) if panel_path in tar.getnames() else None
        return compatibility(read_manifest('plugin.json'), panel)
