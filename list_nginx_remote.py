import paramiko

hostname = "195.43.142.246"
username = "root"
password = "vsigAP5Ns7"

def list_nginx():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    commands = [
        "ls -la /etc/nginx/sites-available",
        "grep -r 'miniappkanban' /etc/nginx"
    ]
    
    for cmd in commands:
        stdin, stdout, stderr = client.exec_command(cmd)
        print(f"--- {cmd} ---")
        print(stdout.read().decode('utf-8', errors='replace'))
    
    client.close()

if __name__ == "__main__":
    list_nginx()
