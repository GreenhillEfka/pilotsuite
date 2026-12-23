"""Read-only proof for opening the exact original Supervisor update card.

This never installs, invokes a service, creates a backup, or reaches Supervisor.
The Home Assistant frontend owns its original entity dialog and any later
explicit user update action.
"""
from datetime import datetime
import re
from .store_version_observation import APP_SLUG, observe_store_version

SCHEMA = 'pilotsuite/native-store-original/1'


def project_store_original(registry, states, *, current_admin, can_control, install_service, install_mask):
    if current_admin is not True or install_service is not True or type(install_mask) is not int or install_mask <= 0:
        return None
    observation = observe_store_version(registry, states, fresh=True)
    if observation.get('state') != 'available':
        return None
    entity = observation.get('entity_id')
    rows = [row for row in registry if isinstance(row, dict) and row.get('platform') == 'hassio'
            and row.get('unique_id') == APP_SLUG + '_version_latest' and row.get('entity_id') == entity]
    if len(rows) != 1:
        return None
    row = rows[0]
    if (row.get('hidden_by', True) is not None or row.get('disabled_by', True) is not None or
            not isinstance(row.get('registry_id'), str) or not re.fullmatch(r'[0-9a-f]{32}', row['registry_id']) or
            can_control(entity) is not True):
        return None
    state = states[entity]
    attrs = state['attributes']
    features = attrs.get('supported_features')
    progress = attrs.get('in_progress')
    if (type(features) is not int or not 0 < features <= 2147483647 or features & install_mask != install_mask or
            not (progress is False or type(progress) in (int, float) and progress == 0)):
        return None
    reported, context = state.get('reported'), state.get('context')
    if (not isinstance(reported, str) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:\+00:00|Z)', reported) or
            not isinstance(context, str) or not re.fullmatch(r'[a-zA-Z0-9._:-]{1,128}', context)):
        return None
    try:
        if datetime.fromisoformat(reported).tzinfo is None:
            return None
    except ValueError:
        return None
    return {'schema': SCHEMA, 'entity': entity, 'registry_id': row['registry_id'],
            'installed_version': observation['installed_version'], 'latest_version': observation['latest_version'],
            'features': features, 'reported': reported, 'context': context}
