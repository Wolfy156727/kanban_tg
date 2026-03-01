import paramiko

hostname = "195.43.142.246"
username = "root"
password = "vsigAP5Ns7"

def check_ps():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    stdin, stdout, stderr = client.exec_command("ps aux | grep uvicorn")
    print(stdout.read().decode('utf-8', errors='replace'))
    
    client.close()

if __name__ == "__main__":
    check_ps()
