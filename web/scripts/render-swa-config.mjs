// Renders dist/staticwebapp.config.json from the template, injecting the Entra tenant id.
// Tenant id comes from AZURE_TENANT_ID (set by azd). Without it we fail the build rather than ship a broken auth config,
// unless SWA_ALLOW_NO_TENANT=1 (local builds / CI checks).
import { readFileSync, writeFileSync, rmSync } from 'node:fs';

const tenant = process.env.AZURE_TENANT_ID;
if (!tenant && process.env.SWA_ALLOW_NO_TENANT !== '1') {
  console.error('AZURE_TENANT_ID is not set. Run via `azd deploy` or set SWA_ALLOW_NO_TENANT=1 for a local build.');
  process.exit(1);
}
if (tenant && !/^[0-9a-f-]{36}$/i.test(tenant)) {
  console.error('AZURE_TENANT_ID is not a GUID');
  process.exit(1);
}
const tpl = readFileSync('dist/staticwebapp.config.template.json', 'utf8');
writeFileSync('dist/staticwebapp.config.json', tpl.replace('__TENANT_ID__', tenant ?? '00000000-0000-0000-0000-000000000000'));
rmSync('dist/staticwebapp.config.template.json');
