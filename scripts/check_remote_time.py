import paramiko

hostname = "195.43.142.246"
username = "root"
password = "UsDc71gP4l"

def check_time():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    stdin, stdout, stderr = client.exec_command("date")
    print(f"Remote Date: {stdout.read().decode('utf-8').strip()}")
    
    client.close()

if __name__ == "__main__":
    check_time()
