import paramiko

hostname = "195.43.142.246"
username = "root"
password = "vsigAP5Ns7"

def check_nginx():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    commands = [
        "ls -la /etc/nginx/sites-enabled",
        "cat /etc/nginx/sites-enabled/default",
        "cat /etc/nginx/nginx.conf"
    ]
    
    for cmd in commands:
        print(f"Running: {cmd}")
        stdin, stdout, stderr = client.exec_command(cmd)
        print(stdout.read().decode('utf-8', errors='replace'))
    
    client.close()

if __name__ == "__main__":
    check_nginx()
