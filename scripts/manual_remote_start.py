import paramiko

hostname = "195.43.142.246"
username = "root"
password = "vsigAP5Ns7"

def manual_start():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    cmd = "export $(cat /root/tg-task/backend/.env | xargs) && node /root/tg-task/backend/dist/index.js"
    print(f"Running manual start: {cmd}")
    stdin, stdout, stderr = client.exec_command(cmd)
    
    # Wait for a bit
    import time
    time.sleep(5)
    
    print("--- Stdout ---")
    print(stdout.read().decode('utf-8', errors='replace').encode('ascii', 'ignore').decode('ascii'))
    print("--- Stderr ---")
    print(stderr.read().decode('utf-8', errors='replace').encode('ascii', 'ignore').decode('ascii'))
    
    client.close()

if __name__ == "__main__":
    manual_start()
