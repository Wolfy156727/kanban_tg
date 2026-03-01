import paramiko

hostname = "195.43.142.246"
username = "root"
password = "wEK2O3tnN1" # Updated password

def check_nginx_logs():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    print("--- Nginx Access Logs (last 50) ---")
    stdin, stdout, stderr = client.exec_command("tail -n 50 /var/log/nginx/access.log")
    print(stdout.read().decode('utf-8'))
    
    print("--- Nginx Error Logs (last 50) ---")
    stdin, stdout, stderr = client.exec_command("tail -n 50 /var/log/nginx/error.log")
    print(stdout.read().decode('utf-8'))
    
    client.close()

if __name__ == "__main__":
    check_nginx_logs()
