import paramiko

hostname = "195.43.142.246"
username = "root"
password = "UsDc71gP4l"

def check_pm2_logs():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    # Check all pm2 logs
    stdin, stdout, stderr = client.exec_command("pm2 logs --lines 100 --no-colors")
    print(stdout.read().decode('utf-8', errors='replace').encode('ascii', 'ignore').decode('ascii'))
    
    client.close()

if __name__ == "__main__":
    check_pm2_logs()
