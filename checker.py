#Actually checks for dangerous permissions
import sys
text=sys.stdin.read()

if "DUMP"in text:
	print("Warning: Dump found")
