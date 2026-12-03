#!/bin/bash
echo Whats your app name?
app=$(python3 app.py)
echo Now what is its apk files path?
result=$(python3 Apk_autopsy.py)
echo "Python said: $result"
cd "$result"
echo Decompiling apk...

apk=$result/$app

apktool d $apk -o out_folder -f
cd out_folder
echo The app requests the following permissions
echo

echo -PACKAGE_NAME-
grep -o 'package="[^"]*"' AndroidManifest.xml
echo
echo -APP_PERMISSIONS-
grep -o 'android.permission.[A-Z_]*' AndroidManifest.xml | sort -u>permissions.txt
python3 checker.py

