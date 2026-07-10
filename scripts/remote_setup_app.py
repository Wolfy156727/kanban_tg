import paramiko

hostname = "195.43.142.246"
username = "root"
password = "UsDc71gP4l" # Using the new password provided by the user

def remote_setup():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    commands = [
        "mkdir -p /root/tg-task",
        "unzip -o /root/deploy.zip -d /root/tg-task",
        "cd /root/tg-task/backend && mv -f server.env .env || true",
        "cd /root/tg-task/backend && npm install --omit=dev",
        "cd /root/tg-task/backend && npx prisma db push",
        "pm2 stop tg-task || true",
        "pm2 start /root/tg-task/backend/dist/index.js --name tg-task"
    ]
    
    for cmd in commands:
        stdin, stdout, stderr = client.exec_command(cmd)
        # Avoid terminal encoding issues by only printing non-problematic parts or using a safe way
        out = stdout.read().decode('utf-8', errors='replace')
        err = stderr.read().decode('utf-8', errors='replace')
        if out: print(f"Output for {cmd}: {out[:500]}...")
        if err: print(f"Error for {cmd}: {err[:500]}...")
    
    client.close()

if __name__ == "__main__":
    remote_setup()
