import paramiko

hostname = "195.43.142.246"
username = "root"
password = "vsigAP5Ns7"

def list_miniapp():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    stdin, stdout, stderr = client.exec_command("ls -la /opt/gq-logistics/miniapp")
    print(stdout.read().decode('utf-8', errors='replace'))
    
    # Also check for css files
    stdin, stdout, stderr = client.exec_command("find /opt/gq-logistics/miniapp -name '*.css' -o -name '*.js'")
    print("--- Static Assets ---")
    print(stdout.read().decode('utf-8', errors='replace'))
    
    client.close()

if __name__ == "__main__":
    list_miniapp()
