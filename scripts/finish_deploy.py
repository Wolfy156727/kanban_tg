import paramiko
import os

hostname = "195.43.142.246"
username = "root"
password = "0DAjze8ynl"

def finish_deploy():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    commands = [
        "cd /root/tg-task/backend && mv -f server.env .env || true",
        "cd /root/tg-task/backend && npm install --omit=dev",
        "cd /root/tg-task/backend && npx prisma generate",
        "cd /root/tg-task/backend && npx prisma db push",
        "pm2 delete tg-task || true",
        "cd /root/tg-task/backend && pm2 start dist/index.js --name tg-task",
        "pm2 save"
    ]
    
    for cmd in commands:
        print(f"Executing: {cmd}")
        stdin, stdout, stderr = client.exec_command(cmd)
        out = stdout.read().decode('utf-8', errors='replace')
        err = stderr.read().decode('utf-8', errors='replace')
        print(out)
        if err:
            print(f"STDERR: {err}")
            
    client.close()
    print("Done.")

if __name__ == "__main__":
    finish_deploy()
