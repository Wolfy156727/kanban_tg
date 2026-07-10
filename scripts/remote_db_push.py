import paramiko

hostname = "195.43.142.246"
username = "root"
password = "UsDc71gP4l"

def push_db():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    print("Running prisma db push...")
    stdin, stdout, stderr = client.exec_command("cd /root/tg-task/backend && npx prisma db push")
    print(stdout.read().decode('utf-8'))
    print(stderr.read().decode('utf-8'))
    
    client.close()

if __name__ == "__main__":
    push_db()
