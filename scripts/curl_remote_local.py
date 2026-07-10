import paramiko

hostname = "195.43.142.246"
username = "root"
password = "vsigAP5Ns7"

def curl_local():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    stdin, stdout, stderr = client.exec_command("curl -L http://localhost:8000/miniappkanban")
    print(stdout.read().decode('utf-8', errors='replace')[:2000])
    
    client.close()

if __name__ == "__main__":
    curl_local()
