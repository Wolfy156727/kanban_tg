import paramiko

hostname = "195.43.142.246"
username = "root"
password = "vsigAP5Ns7"

def force_update_env():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    new_url = "https://195-43-142-246.sslip.io/miniappkanban"
    content = f"""PORT=3001
DATABASE_URL="postgresql://tguser:tgpass@localhost:5432/tg_task?schema=public"
TELEGRAM_BOT_TOKEN="8415887546:AAHWnWlpILq6i4kdQ5Ni_Ph1_-DIootOdSE"
JWT_SECRET="your_jwt_secret"
MINI_APP_URL="{new_url}"
"""
    # Write to a temp file and move it
    with open("temp.env", "w") as f:
        f.write(content)
        
    sftp = client.open_sftp()
    sftp.put("temp.env", "/root/tg-task/backend/.env")
    sftp.close()
    
    client.exec_command("pm2 restart tg-task")
    client.close()
    print("Remote .env force updated and app restarted.")

if __name__ == "__main__":
    force_update_env()
