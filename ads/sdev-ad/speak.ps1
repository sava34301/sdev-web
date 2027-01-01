param([string]$json)
# Speaks each line of a JSON list {id,voice,rate,pitch,text} into <id>.wav with the voices installed in Windows.
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[void][Windows.Media.SpeechSynthesis.SpeechSynthesizer,Windows.Media.SpeechSynthesis,ContentType=WindowsRuntime]
[void][Windows.Storage.Streams.DataReader,Windows.Storage.Streams,ContentType=WindowsRuntime]
$as=([System.WindowsRuntimeSystemExtensions].GetMethods()|?{$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'})[0]
function Wait-Op($op,$type){$t=$as.MakeGenericMethod($type).Invoke($null,@($op));$t.Wait();$t.Result}
$out=Split-Path -Parent (Resolve-Path $json)
$items=[IO.File]::ReadAllText((Resolve-Path $json),[Text.Encoding]::UTF8)|ConvertFrom-Json
$syn=New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer
foreach($i in $items){
 $syn.Voice=[Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices|?{$_.DisplayName -eq "Microsoft $($i.voice)"}|select -First 1
 $syn.Options.SpeakingRate=[double]$i.rate;$syn.Options.AudioPitch=[double]$i.pitch
 $st=Wait-Op ($syn.SynthesizeTextToStreamAsync($i.text)) ([Windows.Media.SpeechSynthesis.SpeechSynthesisStream])
 $r=New-Object Windows.Storage.Streams.DataReader($st.GetInputStreamAt(0));[void](Wait-Op ($r.LoadAsync([uint32]$st.Size)) ([uint32]))
 $b=New-Object byte[] $st.Size;$r.ReadBytes($b);[IO.File]::WriteAllBytes((Join-Path $out "$($i.id).wav"),$b)
}
