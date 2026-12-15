; Registers the Explorer thumbnail provider for .litematic files (per-user).

!define THUMB_CLSID "{9C3B5C57-7D3A-4E0F-8B1E-6A5D2F1C4E91}"
!define THUMB_HANDLER_IID "{e357fccd-a995-4576-b01f-234630154e96}"

!macro NSIS_HOOK_POSTINSTALL
  ${If} ${FileExists} "$INSTDIR\litematic_thumbnailer.dll"
    WriteRegStr HKCU "Software\Classes\CLSID\${THUMB_CLSID}" "" "Litematic Viewer Thumbnail Provider"
    WriteRegStr HKCU "Software\Classes\CLSID\${THUMB_CLSID}\InprocServer32" "" "$INSTDIR\litematic_thumbnailer.dll"
    WriteRegStr HKCU "Software\Classes\CLSID\${THUMB_CLSID}\InprocServer32" "ThreadingModel" "Apartment"
    WriteRegStr HKCU "Software\Classes\.litematic\ShellEx\${THUMB_HANDLER_IID}" "" "${THUMB_CLSID}"
    System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  DeleteRegKey HKCU "Software\Classes\.litematic\ShellEx\${THUMB_HANDLER_IID}"
  DeleteRegKey HKCU "Software\Classes\CLSID\${THUMB_CLSID}"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
