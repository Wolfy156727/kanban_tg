import paramiko

hostname = "195.43.142.246"
username = "root"
password = "vsigAP5Ns7"

def read_file_safely(path):
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    stdin, stdout, stderr = client.exec_command(f"cat {path}")
    content = stdout.read().decode('utf-8', errors='replace')
    client.close()
    return content

if __name__ == "__main__":
    content = read_file_safely("/opt/gq-logistics/app/miniapp_api.py")
    # Write to a local file to avoid terminal encoding issues
    with open("miniapp_api_remote.py", "w", encoding="utf-8") as f:
        f.write(content)
    print("File saved to miniapp_api_remote.py")
