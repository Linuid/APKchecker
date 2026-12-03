#!/bin/bash
echo Whats your app name?
app=$(python3 app.py)
echo Now what is its apk files path?
result=$(python3 Apk_autopsy.py)
echo "Python said: $result"
echo Decompiling apk...

apk=$result/$app
apk2=$result/out_folder

apktool d $apk -o out_folder -f
echo The app requests the following permissions
echo Requesting…

echo -PACKAGE_NAME-
grep -o 'package="[^"]*"' $apk2/AndroidManifest.xml
echo
echo -APP_PERMISSIONS-
grep -o 'android\.permission\.[A-Z_]*' $apk2/AndroidManifest.xml | sort -u>permissions.txt
cat permissions.txt
echo ----------
python checker.py
echo ..............
echo ----
echo ALL DONE
rm -rf out_folder permissions.txt
