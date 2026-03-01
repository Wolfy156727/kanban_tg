import paramiko

hostname = "195.43.142.246"
username = "root"
password = "vsigAP5Ns7"

def search_files():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    # Search for directories that might contain the frontend code for the reference app
    commands = [
        "find / -maxdepth 3 -name '*kanban*' 2>/dev/null",
        "ls -la /var/www",
        "ls -la /root"
    ]
    
    for cmd in commands:
        print(f"Running: {cmd}")
        stdin, stdout, stderr = client.exec_command(cmd)
        print(stdout.read().decode('utf-8', errors='replace'))
    
    client.close()

if __name__ == "__main__":
    search_files()
