import paramiko
import os
import subprocess
import sys

hostname = "45.8.230.12"
username = "root"
password = "Itg5DkBz7z" # New server credentials

def log(msg):
    try:
        print(msg.encode(sys.stdout.encoding, errors='replace').decode(sys.stdout.encoding))
    except:
        print(msg.encode('ascii', errors='replace').decode('ascii'))
    try:
        with open("deploy_log.txt", "a", encoding='utf-8') as f:
            f.write(msg + "\n")
    except:
        pass

def deploy():
    if os.path.exists("deploy_log.txt"):
        os.remove("deploy_log.txt")
    log("Starting deployment...")
    base_dir = os.path.dirname(os.path.abspath(__file__))
    deploy_dir = os.path.join(base_dir, "deploy")
    
    # 0. Clean and prepare local deploy folder
    log("Preparing local deploy folder...")
    subprocess.run(["powershell", "-Command", f"if (Test-Path '{deploy_dir}') {{ Remove-Item -Path '{deploy_dir}' -Recurse -Force -ErrorAction SilentlyContinue }}; New-Item -ItemType Directory -Path '{deploy_dir}' -Force; New-Item -ItemType Directory -Path '{os.path.join(deploy_dir, 'backend')}' -Force; New-Item -ItemType Directory -Path '{os.path.join(deploy_dir, 'frontend')}' -Force; New-Item -ItemType Directory -Path '{os.path.join(deploy_dir, 'backend', 'dist')}' -Force; New-Item -ItemType Directory -Path '{os.path.join(deploy_dir, 'frontend', 'dist')}' -Force"], shell=True)

    # 1. Build
    log("Building frontend...")
    subprocess.run(["npm", "run", "build"], cwd=os.path.join(base_dir, "frontend"), shell=True)
    log("Building backend...")
    subprocess.run(["npm", "run", "build"], cwd=os.path.join(base_dir, "backend"), shell=True)
    
    # 2. Prepare deploy folder
    log("Copying files to deploy folder...")
    # Frontend
    subprocess.run(["powershell", "-Command", f"Copy-Item -Path '{os.path.join(base_dir, 'frontend/dist/*')}' -Destination '{os.path.join(deploy_dir, 'frontend/dist')}' -Recurse -Force"], shell=True)
    # Backend
    subprocess.run(["powershell", "-Command", f"Copy-Item -Path '{os.path.join(base_dir, 'backend/dist/*')}' -Destination '{os.path.join(deploy_dir, 'backend/dist')}' -Recurse -Force"], shell=True)
    subprocess.run(["powershell", "-Command", f"Copy-Item -Path '{os.path.join(base_dir, 'backend/prisma')}' -Destination '{os.path.join(deploy_dir, 'backend/')}' -Recurse -Force"], shell=True)
    subprocess.run(["powershell", "-Command", f"Copy-Item -Path '{os.path.join(base_dir, 'backend/package.json')}' -Destination '{os.path.join(deploy_dir, 'backend/')}' -Force"], shell=True)
    subprocess.run(["powershell", "-Command", f"Copy-Item -Path '{os.path.join(base_dir, 'backend/.env')}' -Destination '{os.path.join(deploy_dir, 'backend/server.env')}' -Force"], shell=True)
    
    # Compress
    log("Compressing archive using tar...")
    subprocess.run(["tar", "-czf", os.path.join(base_dir, "deploy.tar.gz"), "-C", deploy_dir, "."], shell=True)
    
    # 3. Upload
    log(f"Connecting to {hostname}...")
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    try:
        client.connect(hostname, username=username, password=password, timeout=120, banner_timeout=120)
    except Exception as e:
        log(f"Connection failed: {e}")
        return
    
    sftp = client.open_sftp()
    log("Uploading deploy.tar.gz...")
    def progress(transferred, total):
        if total > 0:
            percent = (transferred / total) * 100
            if int(percent) % 25 == 0:
                log(f"Upload progress: {percent:.1f}%")
    
    try:
        sftp.remove("/root/deploy.tar.gz")
    except:
        pass
        
    sftp.put(os.path.join(base_dir, "deploy.tar.gz"), "/root/deploy.tar.gz", callback=progress)
    sftp.close()
    
    # 4. Remote setup
    log("Setting up on server...")
    commands = [
        "mkdir -p /root/tg-task",
        "tar -xzf /root/deploy.tar.gz -C /root/tg-task",
        "cd /root/tg-task/backend && mv -f server.env .env || true",
        "cd /root/tg-task/backend && npm install --omit=dev --no-audit --no-fund",
        "cd /root/tg-task/backend && npx prisma generate",
            "cd /root/tg-task/backend && npx prisma db push",
        "pm2 delete tg-task || true",
        "cd /root/tg-task/backend && pm2 start dist/index.js --name tg-task --env production",
        "pm2 save"
    ]
    
    for cmd in commands:
        log(f"Executing: {cmd}")
        stdin, stdout, stderr = client.exec_command(cmd)
        exit_status = stdout.channel.recv_exit_status()
        out = stdout.read().decode('utf-8', errors='replace')
        err = stderr.read().decode('utf-8', errors='replace')
        if exit_status != 0 and "pm2 delete" not in cmd:
            log(f"Error in {cmd} (exit {exit_status}): {err}")
        if out:
            log(f"Output: {out}")
    
    client.close()
    log("\n--- DEPLOY COMPLETE ---")
    log(f"Frontend: https://{hostname}.nip.io/miniappkanban/")

if __name__ == "__main__":
    deploy()
