param location string
param tags object
param token string
param functionAppId string
param functionAppRegion string

// Standard plan: custom Entra registration, linked backend, tenant-locked sign-in.
resource swa 'Microsoft.Web/staticSites@2023-12-01' = {
  name: 'swa-${token}'
  location: location
  tags: union(tags, { 'azd-service-name': 'web' })
  sku: { name: 'Standard', tier: 'Standard' }
  properties: {
    stagingEnvironmentPolicy: 'Disabled'
    allowConfigFileUpdates: true
  }
}

// Linking also registers the "Azure Static Web Apps (Linked)" identity provider on the
// function app, so only traffic proxied through this SWA is accepted.
resource backend 'Microsoft.Web/staticSites/linkedBackends@2023-12-01' = {
  parent: swa
  name: 'api'
  properties: {
    backendResourceId: functionAppId
    region: functionAppRegion
  }
}

output name string = swa.name
output uri string = 'https://${swa.properties.defaultHostname}'
