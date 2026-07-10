import paramiko
c = paramiko.SSHClient()
c.set_missing_host_key_policy(paramiko.AutoAddPolicy())
c.connect('45.8.230.12', username='root', password='Itg5DkBz7z', timeout=15)
i, o, e = c.exec_command('grep -r "195-43-142-246.sslip.io" /root/tg-task/frontend/dist')
print("Frontend matches for old URL:")
print(o.read().decode())
c.close()
