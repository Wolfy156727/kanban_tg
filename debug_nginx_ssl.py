import paramiko

hostname = "45.8.230.12"
username = "root"
password = "Itg5DkBz7z"

def check_nginx_ssl():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    commands = [
        "cat /etc/nginx/sites-available/tg-task"
    ]
    
    for cmd in commands:
        print(f"\n--- EXECUTING: {cmd} ---")
        stdin, stdout, stderr = client.exec_command(cmd)
        out = stdout.read().decode('utf-8', errors='replace')
        err = stderr.read().decode('utf-8', errors='replace')
        if out: print(out)
        if err: print(f"ERROR: {err}")
    
    client.close()

if __name__ == "__main__":
    check_nginx_ssl()
