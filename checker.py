#Actually checks for dangerous permissions
#import sys
#text=sys.stdin.read()

#-TEXT_COLORS-
RED="\033[31m"
GREEN="\033[32m"
YELLOW="\033[33m"
RESET="\033[0m"

with open("permissions.txt") as f:
	contents=f.read()

#a=input("")
if "DUMP"in contents:
	print(f"{RED}Warning: Dump found!{RESET}")

if "INTERNET" in contents:
	print(f"{GREEN}The app uses internet{RESET}")

