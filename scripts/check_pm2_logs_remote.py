import paramiko

hostname = "45.8.230.12"
username = "root"
password = "Itg5DkBz7z" # New server credentials

def check_pm2_logs():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    # Check all pm2 status and logs
    print("--- STATUS ---")
    stdin, stdout, stderr = client.exec_command("pm2 status")
    out = stdout.read().decode('utf-8', errors='replace')
    print(out.encode('ascii', errors='replace').decode('ascii'))
    
    print("--- LOGS ---")
    stdin, stdout, stderr = client.exec_command("cat /root/.pm2/logs/tg-task-out.log | tail -n 50 && cat /root/.pm2/logs/tg-task-error.log | tail -n 50")
    out = stdout.read().decode('utf-8', errors='replace')
    print(out.encode('ascii', errors='replace').decode('ascii'))
    
    client.close()

if __name__ == "__main__":
    check_pm2_logs()
