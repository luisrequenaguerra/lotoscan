"""Add Filesystem privacy declarations and exclude Android app backup.

Operates on generated native platforms. Wallet files are private, not cache.
"""
import argparse
from pathlib import Path
import plistlib
import xml.etree.ElementTree as ET
ROOT=Path(__file__).resolve().parents[1]
A="{http://schemas.android.com/apk/res/android}"
PRIVACY={"NSPrivacyAccessedAPITypes":[{"NSPrivacyAccessedAPIType":"NSPrivacyAccessedAPICategoryFileTimestamp","NSPrivacyAccessedAPITypeReasons":["C617.1"]}]}

def android(check):
    path=ROOT/"android/app/src/main/AndroidManifest.xml"
    tree=ET.parse(path)
    app=tree.getroot().find("application")
    if check:
        assert app.get(A+"allowBackup")=="false"
        assert app.get(A+"dataExtractionRules")=="@xml/lotoscan_data_extraction"
        assert app.get(A+"fullBackupContent")=="@xml/lotoscan_backup"
        return
    ET.register_namespace("android",A[1:-1])
    app.set(A+"allowBackup","false")
    app.set(A+"dataExtractionRules","@xml/lotoscan_data_extraction")
    app.set(A+"fullBackupContent","@xml/lotoscan_backup")
    ET.indent(tree,space="    ")
    tree.write(path,encoding="utf-8",xml_declaration=True)
    res=ROOT/"android/app/src/main/res/xml";res.mkdir(parents=True,exist_ok=True)
    excludes=''.join(f'<exclude domain="{d}" path="."/>' for d in ('root','file','database','sharedpref','external'))
    (res/"lotoscan_data_extraction.xml").write_text('<data-extraction-rules><cloud-backup>'+excludes+'</cloud-backup><device-transfer>'+excludes+'</device-transfer></data-extraction-rules>')
    (res/"lotoscan_backup.xml").write_text('<full-backup-content>'+excludes+'</full-backup-content>')

def ios(check):
    root=ROOT/"ios/App"
    manifest=root/"App/PrivacyInfo.xcprivacy"
    project=root/"App.xcodeproj/project.pbxproj"
    text=project.read_text()
    ref="A10101010101010101010101";build="A10101010101010101010102"
    if not check:
        if manifest.exists():
            data=plistlib.loads(manifest.read_bytes())
            assert data==PRIVACY,"Existing privacy manifest requires manual merge"
        else:
            manifest.write_bytes(plistlib.dumps(PRIVACY))
        if ref not in text:
            replacements={
                "/* Begin PBXBuildFile section */":"/* Begin PBXBuildFile section */\n\t\t"+build+" /* PrivacyInfo.xcprivacy in Resources */ = {isa = PBXBuildFile; fileRef = "+ref+" /* PrivacyInfo.xcprivacy */; };",
                "/* Begin PBXFileReference section */":"/* Begin PBXFileReference section */\n\t\t"+ref+" /* PrivacyInfo.xcprivacy */ = {isa = PBXFileReference; lastKnownFileType = text.xml; path = PrivacyInfo.xcprivacy; sourceTree = \"<group>\"; };",
                "\t\t\t\t504EC30E1FED79650016851F /* Assets.xcassets */,":"\t\t\t\t504EC30E1FED79650016851F /* Assets.xcassets */,\n\t\t\t\t"+ref+" /* PrivacyInfo.xcprivacy */,",
                "\t\t\t\t504EC30F1FED79650016851F /* Assets.xcassets in Resources */,":"\t\t\t\t504EC30F1FED79650016851F /* Assets.xcassets in Resources */,\n\t\t\t\t"+build+" /* PrivacyInfo.xcprivacy in Resources */,"}
            for old,new in replacements.items():
                assert text.count(old)==1,"Unexpected Capacitor Xcode template"
                text=text.replace(old,new)
            project.write_text(text)
    assert plistlib.loads(manifest.read_bytes())==PRIVACY
    assert text.count(ref)==3 and text.count(build)==2,"Privacy manifest must be a bundled resource"

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("platform",choices=("ios","android"))
    p.add_argument("--check",action="store_true")
    args=p.parse_args()
    {"ios":ios,"android":android}[args.platform](args.check)
    print("OK native wallet privacy",args.platform)
