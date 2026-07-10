import paramiko
import time
c = paramiko.SSHClient()
c.set_missing_host_key_policy(paramiko.AutoAddPolicy())
c.connect('45.8.230.12', username='root', password='Itg5DkBz7z', timeout=15)
# Check access log for 502s in the last 2 minutes
i, o, e = c.exec_command('tail -n 100 /var/log/nginx/access.log | grep " 502 "')
print("Recent 502s in Access Log:")
print(o.read().decode())
# Check error log for recent errors
i, o, e = c.exec_command('tail -n 20 /var/log/nginx/error.log')
print("\nRecent Error Log:")
print(o.read().decode())
c.close()
