import paramiko

hostname = "195.43.142.246"
username = "root"
password = "UsDc71gP4l" # Updated password

def check_remote_env():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    stdin, stdout, stderr = client.exec_command("cat /root/tg-task/backend/.env")
    print(stdout.read().decode('utf-8', errors='replace').encode('ascii', 'ignore').decode('ascii'))
    
    client.close()

if __name__ == "__main__":
    check_remote_env()
