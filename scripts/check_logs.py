import paramiko
c = paramiko.SSHClient()
c.set_missing_host_key_policy(paramiko.AutoAddPolicy())
c.connect('45.8.230.12', username='root', password='Itg5DkBz7z', timeout=15)
# Search for 502 in access log
i, o, e = c.exec_command('grep " 502 " /var/log/nginx/access.log')
print("Access Log 502s:")
print(o.read().decode())
# Search for errors in error log
i, o, e = c.exec_command('tail -n 50 /var/log/nginx/error.log')
print("\nRecent Error Log:")
print(o.read().decode())
c.close()
