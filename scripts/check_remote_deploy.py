import paramiko

hostname = "195.43.142.246"
username = "root"
password = "vsigAP5Ns7"

def check_deploy():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    commands = [
        "pm2 status",
        "pm2 logs tg-task --lines 20 --no-colors"
    ]
    
    for cmd in commands:
        stdin, stdout, stderr = client.exec_command(cmd)
        print(f"--- {cmd} ---")
        # Safe printing by encoding to ascii and ignoring errors
        content = stdout.read().decode('utf-8', errors='replace')
        print(content.encode('ascii', 'ignore').decode('ascii'))
    
    client.close()

if __name__ == "__main__":
    check_deploy()
