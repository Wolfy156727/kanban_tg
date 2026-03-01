import paramiko

hostname = "195.43.142.246"
username = "root"
password = "vsigAP5Ns7"

def deploy_bot_update():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    sftp = client.open_sftp()
    
    # Paths (using paths from previous successful builds)
    local_bot_js = "backend/dist/bot/BotService.js"
    remote_bot_js = "/root/tg-task/backend/dist/bot/BotService.js"
    
    print(f"Uploading {local_bot_js}...")
    sftp.put(local_bot_js, remote_bot_js)
    sftp.close()
    
    print("Restarting app via PM2...")
    stdin, stdout, stderr = client.exec_command("pm2 restart tg-task")
    print(stdout.read().decode('utf-8', errors='replace'))
    
    client.close()
    print("Update complete.")

if __name__ == "__main__":
    deploy_bot_update()
