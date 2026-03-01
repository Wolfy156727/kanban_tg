import paramiko

hostname = "195.43.142.246"
username = "root"
password = "vsigAP5Ns7"

def download_assets():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    for path in ["/opt/gq-logistics/miniapp/index.html", "/opt/gq-logistics/miniapp/styles.css"]:
        stdin, stdout, stderr = client.exec_command(f"cat {path}")
        content = stdout.read().decode('utf-8', errors='replace')
        local_name = path.split("/")[-1]
        with open(f"ref_{local_name}", "w", encoding="utf-8") as f:
            f.write(content)
        print(f"Downloaded {path} to ref_{local_name}")
    
    client.close()

if __name__ == "__main__":
    download_assets()
