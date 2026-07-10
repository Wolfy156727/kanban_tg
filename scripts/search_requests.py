import paramiko
import sys

hostname = "45.8.230.12"
username = "root"
password = "Itg5DkBz7z"

def search_requests():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    try:
        client.connect(hostname, username=username, password=password)
        
        print("--- Last 50 requests to /miniappkanban/ ---")
        cmd = "grep '/miniappkanban/' /var/log/nginx/access.log | tail -n 50"
        stdin, stdout, stderr = client.exec_command(cmd)
        out = stdout.read().decode('utf-8', errors='replace')
        print(out.encode('ascii', errors='replace').decode('ascii'))
        
        client.close()
    except Exception as e:
        print(f"Error: {e}")

if __name__ == "__main__":
    search_requests()
