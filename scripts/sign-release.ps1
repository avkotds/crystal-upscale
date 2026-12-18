param(
 [Parameter(Mandatory)][string]$KeyFile,
 [Parameter(Mandatory)][string]$Installer,
 [switch]$Initialize
)
# Release maintainer only. Run with PowerShell 7 on Windows, outside Photoshop.
$ErrorActionPreference="Stop"
if(!$IsWindows){throw "Use the release signing account on Windows."}
$root=(Resolve-Path "$PSScriptRoot/..").Path
$KeyFile=[IO.Path]::GetFullPath($KeyFile)
if($KeyFile.StartsWith($root,[StringComparison]::OrdinalIgnoreCase)){throw "Keep signing material outside the public worktree."}
$ccx=Get-Item -LiteralPath $Installer
$manifest=Get-Content "$root/plugin/manifest.json" -Raw | ConvertFrom-Json
if($manifest.id -cne "com.avkotds.crystalupscale" -or $manifest.version -cnotmatch '^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$'){throw "Wrong package"}
if($ccx.Name -cne "Crystal-Upscale-$($manifest.version).ccx" -or $ccx.Length -gt 4194304){throw "Wrong installer name or size"}
$archive=[IO.Compression.ZipFile]::OpenRead($ccx.FullName)
try{
 $expected=@(git -C $root ls-files -- plugin | ForEach-Object {$_.Substring(7)})
 if(!$expected.Count -or $archive.Entries.Count -ne $expected.Count){throw "Unexpected file count"}
 foreach($entry in $archive.Entries){
  if($entry.FullName -cnotin $expected){throw "Unexpected or duplicate package entry"}
  $expected=@($expected|Where-Object {$_ -cne $entry.FullName})
  $path=Join-Path "$root/plugin" $entry.FullName
  $stream=$entry.Open()
  try{if((Get-FileHash -InputStream $stream).Hash -ne (Get-FileHash -LiteralPath $path).Hash){throw "Package differs from reviewed source"}}
  finally{$stream.Dispose()}
 }
}finally{$archive.Dispose()}
$rsa=[Security.Cryptography.RSA]::Create(3072)
try{
 $scope=[Security.Cryptography.DataProtectionScope]::CurrentUser
 $pin=Join-Path $root 'plugin/release-key.js'
 if($Initialize){
  if((Test-Path $KeyFile) -or (Test-Path $pin)){throw "Refusing to replace an existing signing identity"}
  $plain=$rsa.ExportPkcs8PrivateKey()
  try{$wrapped=[Security.Cryptography.ProtectedData]::Protect($plain,$null,$scope)}
  finally{[Array]::Clear($plain)}
  $handle=[IO.File]::Open($KeyFile,[IO.FileMode]::CreateNew)
  try{$handle.Write($wrapped)}finally{$handle.Dispose()}
  $pub=[Convert]::ToHexString($rsa.ExportParameters($false).Modulus).ToLowerInvariant()
  [IO.File]::WriteAllText($pin,"module.exports=`"$pub`";`n")
  Write-Output 'Created a Windows user-protected signing key and pinned the public modulus. Rebuild before signing.'
  return
 }
 $private=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($KeyFile),$null,$scope)
 try{$used=0;$rsa.ImportPkcs8PrivateKey($private,[ref]$used)}finally{[Array]::Clear($private)}
 $pub=[Convert]::ToHexString($rsa.ExportParameters($false).Modulus).ToLowerInvariant()
 if((Get-Content $pin -Raw).Trim() -cne "module.exports=`"$pub`";"){throw "Wrong signing key"}
 $line=(Get-FileHash $ccx.FullName).Hash.ToLowerInvariant()+"  "+$ccx.Name+"`n"
 $sum=[Text.Encoding]::ASCII.GetBytes($line)
 $sig=$rsa.SignData($sum,[Security.Cryptography.HashAlgorithmName]::SHA256,[Security.Cryptography.RSASignaturePadding]::Pkcs1)
 $target=Join-Path $ccx.DirectoryName 'SHA256SUMS.txt'
 [IO.File]::WriteAllBytes($target,$sum)
 [IO.File]::WriteAllBytes("$target.sig",$sig)
 Write-Output $line.Trim()
}finally{$rsa.Dispose()}