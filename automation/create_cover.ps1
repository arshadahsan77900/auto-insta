Add-Type -AssemblyName System.Drawing
$bmp = New-Object System.Drawing.Bitmap 1080, 1920
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.Clear([System.Drawing.Color]::Black)
$g.Dispose()
$bmp.Save("C:\Users\Ahsan\Desktop\free\short-video-maker\automation\videos\cover_temp.jpg", [System.Drawing.Imaging.ImageFormat]::Jpeg)
$bmp.Dispose()
Write-Host "COVER_CREATED"
