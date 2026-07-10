import paramiko

hostname = "195.43.142.246"
username = "root"
password = "wEK2O3tnN1" # Updated password

def check_raw_logs():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    stdin, stdout, stderr = client.exec_command("cat /root/.pm2/logs/tg-task-error.log")
    print("--- Error Log File Content ---")
    print(stdout.read().decode('utf-8', errors='replace').encode('ascii', 'ignore').decode('ascii'))
    
    stdin, stdout, stderr = client.exec_command("cat /root/.pm2/logs/tg-task-out.log")
    print("--- Out Log File Content ---")
    print(stdout.read().decode('utf-8', errors='replace').encode('ascii', 'ignore').decode('ascii'))
    
    client.close()

if __name__ == "__main__":
    check_raw_logs()
