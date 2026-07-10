import paramiko
c = paramiko.SSHClient()
c.set_missing_host_key_policy(paramiko.AutoAddPolicy())
c.connect('45.8.230.12', username='root', password='Itg5DkBz7z', timeout=15)
# Search for miniappkanban in access log
i, o, e = c.exec_command('grep "miniappkanban" /var/log/nginx/access.log | tail -n 20')
print("Recent miniappkanban requests:")
print(o.read().decode())
c.close()
