import paramiko

hostname = "195.43.142.246"
username = "root"
password = "wEK2O3tnN1" # Using the latest password provided

def restart_clean():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    commands = [
        "pm2 delete tg-task || true",
        "cd /root/tg-task/backend && pm2 start dist/index.js --name tg-task"
    ]
    
    for cmd in commands:
        stdin, stdout, stderr = client.exec_command(cmd)
        print(f"--- {cmd} ---")
        print(stdout.read().decode('utf-8', errors='replace').encode('ascii', 'ignore').decode('ascii'))
    
    # Wait to see if it stays online
    import time
    time.sleep(5)
    
    stdin, stdout, stderr = client.exec_command("pm2 status")
    print("--- Status after 5s ---")
    print(stdout.read().decode('utf-8', errors='replace').encode('ascii', 'ignore').decode('ascii'))
    
    client.close()

if __name__ == "__main__":
    restart_clean()
