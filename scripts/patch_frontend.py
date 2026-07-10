import paramiko
c = paramiko.SSHClient()
c.set_missing_host_key_policy(paramiko.AutoAddPolicy())
c.connect('45.8.230.12', username='root', password='Itg5DkBz7z', timeout=15)
# Use sed to replace the URL in the JS file
cmd = "sed -i 's/195-43-142-246.sslip.io/45.8.230.12.nip.io/g' /root/tg-task/frontend/dist/assets/index-D8Vpm2fD.js"
i, o, e = c.exec_command(cmd)
print("Patching result:")
print(o.read().decode())
print(e.read().decode())
c.close()
