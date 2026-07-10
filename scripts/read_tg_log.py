import paramiko
c = paramiko.SSHClient()
c.set_missing_host_key_policy(paramiko.AutoAddPolicy())
c.connect('45.8.230.12', username='root', password='Itg5DkBz7z', timeout=15)
i, o, e = c.exec_command('cat /root/.pm2/logs/tg-task-out.log')
out = o.read().decode('utf-8', 'replace')
print(out.encode('ascii', 'ignore').decode('ascii'))
c.close()
