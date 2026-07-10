import paramiko
import sys

hostname = "45.8.230.12"
username = "root"
password = "Itg5DkBz7z"

def deep_check():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    try:
        client.connect(hostname, username=username, password=password)
        
        print("--- Checking for ANY 502 errors in recent access logs ---")
        # Search for 502 in the whole access log
        cmd = "grep ' 502 ' /var/log/nginx/access.log | tail -n 50"
        stdin, stdout, stderr = client.exec_command(cmd)
        print(stdout.read().decode('utf-8', errors='replace'))
        
        print("--- Checking for ANY 499 errors (Client Closed Connection) ---")
        cmd = "grep ' 499 ' /var/log/nginx/access.log | tail -n 20"
        stdin, stdout, stderr = client.exec_command(cmd)
        print(stdout.read().decode('utf-8', errors='replace'))

        print("--- Checking Nginx Error Log for 'upstream' or 'connection refused' ---")
        cmd = "grep -E 'upstream|refused|timeout' /var/log/nginx/error.log | tail -n 50"
        stdin, stdout, stderr = client.exec_command(cmd)
        print(stdout.read().decode('utf-8', errors='replace'))

        print("--- Checking PM2 Process restarts/uptime ---")
        cmd = "pm2 status"
        stdin, stdout, stderr = client.exec_command(cmd)
        print(stdout.read().decode('utf-8', errors='replace'))

        client.close()
    except Exception as e:
        print(f"Error: {e}")

if __name__ == "__main__":
    deep_check()
