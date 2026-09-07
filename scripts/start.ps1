# GEN2 Internet startup script
# Windows PowerShell wrapper
# Usage: .\start.ps1

Write-Host 'Installing dependencies...'

npm install

Write-Host 'Building packages...'
npm run build

Write-Host 'Starting the GEN2 node (bridge)...'
npm run dev