import paramiko

hostname = "195.43.142.246"
username = "root"
password = "vsigAP5Ns7"

def find_frontend():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    # Look for any files containing 'Kanban' or 'miniapp' in their names or contents
    commands = [
        "grep -r 'miniappkanban' /root 2>/dev/null",
        "find / -name '*miniapp*' 2>/dev/null",
        "find / -name '*kanban*' 2>/dev/null"
    ]
    
    for cmd in commands:
        print(f"Running: {cmd}")
        stdin, stdout, stderr = client.exec_command(cmd)
        print(stdout.read().decode('utf-8', errors='replace')[:1000])
    
    client.close()

if __name__ == "__main__":
    find_frontend()
