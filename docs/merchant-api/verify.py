"""Validate the published merchant contract without sending API requests."""

import json
import subprocess
from pathlib import Path

from openapi_schema_validator import OAS30Validator, oas30_format_checker
from openapi_spec_validator import validate_spec


HERE = Path(__file__).resolve().parent
spec = json.loads((HERE / 'openapi.json').read_text())
collection = json.loads((HERE / 'merchant.postman_collection.json').read_text())
validate_spec(spec)


def resolve(node):
    if isinstance(node, list):
        return [resolve(item) for item in node]
    if not isinstance(node, dict):
        return node
    if '$ref' in node:
        assert node['$ref'].startswith('#/'), 'Schema reference is not self-contained'
        target = spec
        for segment in node['$ref'][2:].split('/'):
            target = target[segment.replace('~1', '/').replace('~0', '~')]
        return resolve(target)
    return {key: resolve(value) for key, value in node.items()}


def validator(name):
    return OAS30Validator(resolve(spec['components']['schemas'][name]), format_checker=oas30_format_checker)


checked_examples = 0
for path in spec['paths'].values():
    for operation in path.values():
        containers = [operation.get('requestBody', {})]
        containers += list(operation.get('responses', {}).values())
        for container in containers:
            for media in container.get('content', {}).values():
                check = OAS30Validator(resolve(media['schema']), format_checker=oas30_format_checker)
                examples = ([media['example']] if 'example' in media else [])
                examples += [example['value'] for example in media.get('examples', {}).values()]
                for example in examples:
                    check.validate(example)
                    checked_examples += 1

pay = validator('PayWithSessionRequest')
valid_auth = {'order': {'action': 'AUTH', 'amount': {'currencyCode': 'AED', 'value': 0}}}
pay.validate(valid_auth)
invalid_cases = [{}, {'action': 'AUTH', 'amount': {'currencyCode': 'AED', 'value': 1500}}]
for action, amount in [('SALE', 0), ('AUTH', -1), ('AUTH', '1500')]:
    invalid_cases.append({'order': {'action': action, 'amount': {'currencyCode': 'AED', 'value': amount}}})
for value in invalid_cases:
    assert not pay.is_valid(value), f'Invalid Pay request accepted: {value}'

create = validator('CreateSessionRequest')
create.validate({})
create.validate(None)
assert not create.is_valid({'orderDetails': {}}), 'Missing order action/amount accepted'
assert not create.is_valid({'uiConfig': {'showFinalScreen': 'SHOW'}}), 'Wrong confirmation contract accepted'
flags = spec['components']['schemas']['SessionUiConfig']['properties']
assert flags['showFinalScreen']['default'] is False

expected_routes = {
    '/identity/auth/access-token',
    '/payment-tokenization/outlets/{outletRef}/sessions',
    '/transactions/outlets/{outletId}/payment/pts-session/{sessionId}',
    '/transactions/outlets/{outletRef}/orders/{orderRef}',
}
assert set(spec['paths']) == expected_routes, 'Merchant API boundary changed'
assert len(collection['item']) == 6
secret_variables = {
    'createSessionApiKey', 'tokenizationSdkApiKey', 'merchantApiKey',
    'createSessionAccessToken', 'tokenizationAccessToken', 'merchantAccessToken',
    'sessionRef', 'orderReference', 'paymentContinuationUrl',
}
variables = {item['key']: item.get('value', '') for item in collection['variable']}
assert all(variables[key] == '' for key in secret_variables), 'Export contains private values'
for item in collection['item']:
    raw = item['request']['url']['raw']
    assert '/api/outlets/' not in raw, 'SDK-internal request leaked into merchant collection'
    for event in item.get('event', []):
        script = '\n'.join(event['script']['exec'])
        assert 'pm.visualizer.set(' in script
        subprocess.run(['node', '--check', '-'], input=script, text=True, check=True,
                       stdout=subprocess.PIPE, stderr=subprocess.PIPE)

runtime_check = r'''
const assert = require('node:assert/strict');
const vm = require('node:vm');
const collection = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
const values = new Map(collection.variable.map(item => [item.key, item.value]));
const refs = {
  session: '00000000-0000-4000-8000-000000000001',
  order: '00000000-0000-4000-8000-000000000003',
};
const responses = [
  {access_token: 'SENSITIVE_TOKEN_CREATE'},
  {session_id: refs.session, expires_in: 600},
  {access_token: 'SENSITIVE_TOKEN_SDK'},
  {access_token: 'SENSITIVE_TOKEN_MERCHANT'},
  {orderReference: refs.order, reference: 'payment-ref', state: 'AWAIT_3DS',
   _links: {payment: {href: 'https://paypage.example.com/?code=SENSITIVE_ONE_TIME_CODE'}}},
  {reference: refs.order, _embedded: {payment: [{state: 'AUTHORISED'}]}},
];
let rendered = 0;
collection.item.forEach((item, index) => {
  const body = {...responses[index], card: {pan: 'SENSITIVE_CARD_DATA'}};
  const code = index === 1 || index === 4 ? 201 : 200;
  const pm = {
    info: {requestName: item.name},
    test: (_name, callback) => callback(),
    expect: value => ({to: {be: {a: type => {
      assert.equal(typeof value, type);
      return {and: {not: {get empty() {assert.notEqual(value.length, 0); return true;}}}};
    }}}}),
    environment: {get: key => values.get(key), set: (key, value) => values.set(key, value),
                  unset: key => values.delete(key)},
    response: {code, json: () => body, to: {have: {status: expected => assert.equal(code, expected)}},
               headers: {get: key => key === 'X-Correlation-ID' ? 'example-correlation-id' : null}},
    visualizer: {set: (template, data) => {
      assert.equal(data.http, code);
      assert.equal(data.step, item.name);
      assert(!JSON.stringify({template, data}).includes('SENSITIVE_'),
             'Visualizer exposes credentials, card data or a one-time URL');
      rendered += 1;
    }},
  };
  for (const event of item.event) vm.runInNewContext(event.script.exec.join('\n'), {pm});
});
assert.equal(rendered, 6);
assert.equal(values.get('sessionRef'), refs.session);
assert.equal(values.get('orderReference'), refs.order);
assert.equal(values.get('paymentState'), 'AUTHORISED');
assert(values.get('paymentContinuationUrl').includes('SENSITIVE_ONE_TIME_CODE'));
console.log(JSON.stringify({visualizerRuntimeChecks: rendered, finalState: values.get('paymentState')}));
'''
runtime = subprocess.run(['node', '-e', runtime_check], input=json.dumps(collection), text=True,
                         check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
print(runtime.stdout.strip())

print(json.dumps({'openapi': 'valid', 'requestResponseExamples': checked_examples,
                  'invalidPayCasesRejected': len(invalid_cases),
                  'merchantOperations': len(spec['paths']), 'postmanRequests': len(collection['item']),
                  'postmanScripts': 'syntax valid', 'networkRequestsSent': 0}))
