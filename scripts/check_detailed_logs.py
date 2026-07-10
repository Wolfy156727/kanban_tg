import paramiko

hostname = "195.43.142.246"
username = "root"
password = "vsigAP5Ns7"

def check_logs():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    # Get the last 100 lines of error logs and output logs
    print("--- PM2 ERR LOGS ---")
    stdin, stdout, stderr = client.exec_command("pm2 logs tg-task --lines 100 --err --no-colors")
    print(stdout.read().decode('utf-8', errors='replace').encode('ascii', 'ignore').decode('ascii'))
    
    print("--- PM2 OUT LOGS ---")
    stdin, stdout, stderr = client.exec_command("pm2 logs tg-task --lines 100 --out --no-colors")
    print(stdout.read().decode('utf-8', errors='replace').encode('ascii', 'ignore').decode('ascii'))
    
    client.close()

if __name__ == "__main__":
    check_logs()
