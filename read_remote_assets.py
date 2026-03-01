import paramiko

hostname = "195.43.142.246"
username = "root"
password = "vsigAP5Ns7"

def read_assets():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    for path in ["/opt/gq-logistics/miniapp/index.html", "/opt/gq-logistics/miniapp/styles.css"]:
        print(f"--- {path} ---")
        stdin, stdout, stderr = client.exec_command(f"cat {path}")
        print(stdout.read().decode('utf-8', errors='replace'))
    
    client.close()

if __name__ == "__main__":
    read_assets()
