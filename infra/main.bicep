targetScope = 'subscription'

@minLength(1)
@maxLength(30)
@description('azd environment name, used in resource names and tags.')
param environmentName string

@description('Primary region. Must support Static Web Apps (westeurope, westus2, centralus, eastus2, eastasia) and Functions Flex Consumption.')
@allowed(['westeurope', 'westus2', 'centralus', 'eastus2'])
param location string = 'westeurope'

@description('Email that receives budget alerts.')
param budgetContactEmail string

@description('Monthly budget in the billing currency; alerts at 80% actual and 100% forecast.')
param monthlyBudgetEur int = 15

var tags = { 'azd-env-name': environmentName, app: 'workout-journal' }
var token = toLower(uniqueString(subscription().id, environmentName, location))

resource rg 'Microsoft.Resources/resourceGroups@2024-03-01' = {
  name: 'rg-${environmentName}'
  location: location
  tags: tags
}

module monitoring 'modules/monitoring.bicep' = {
  scope: rg
  name: 'monitoring'
  params: { location: location, tags: tags, token: token }
}

module storage 'modules/storage.bicep' = {
  scope: rg
  name: 'storage'
  params: { location: location, tags: tags, token: token }
}

module api 'modules/functionapp.bicep' = {
  scope: rg
  name: 'api'
  params: {
    location: location
    tags: tags
    token: token
    storageAccountName: storage.outputs.name
    deploymentContainerName: storage.outputs.deploymentContainerName
    appInsightsConnectionString: monitoring.outputs.appInsightsConnectionString
  }
}

module web 'modules/staticwebapp.bicep' = {
  scope: rg
  name: 'web'
  params: {
    location: location
    tags: tags
    token: token
    functionAppId: api.outputs.id
    functionAppRegion: location
  }
}

module budget 'modules/budget.bicep' = {
  scope: rg
  name: 'budget'
  params: { name: 'budget-${environmentName}', amount: monthlyBudgetEur, contactEmail: budgetContactEmail }
}

output AZURE_LOCATION string = location
// Read by the web build (render-swa-config.mjs); azd stores outputs in the environment.
output AZURE_TENANT_ID string = tenant().tenantId
output AZURE_RESOURCE_GROUP string = rg.name
output STORAGE_ACCOUNT_NAME string = storage.outputs.name
output WEB_NAME string = web.outputs.name
output WEB_URI string = web.outputs.uri
output API_NAME string = api.outputs.name
output TABLE_STORAGE_ENDPOINT string = storage.outputs.tableEndpoint
