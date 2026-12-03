#This file ask for the users apk name

app_name=(input(""))

if ".apk" not in app_name:
	print(app_name+ ".apk")

if ".apk" in app_name:
	print(app_name)
