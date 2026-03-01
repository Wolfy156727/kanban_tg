import paramiko
import hashlib

hostname = "195.43.142.246"
username = "root"
password = "UsDc71gP4l"

def get_remote_md5(path):
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    stdin, stdout, stderr = client.exec_command(f"md5sum {path}")
    result = stdout.read().decode('utf-8').split()[0]
    client.close()
    return result

def get_local_md5(path):
    with open(path, "rb") as f:
        return hashlib.md5(f.read()).hexdigest()

if __name__ == "__main__":
    remote_path = "/root/tg-task/backend/dist/services/WorkspaceService.js"
    local_path = "backend/dist/services/WorkspaceService.js"
    
    remote_md5 = get_remote_md5(remote_path)
    local_md5 = get_local_md5(local_path)
    
    print(f"Remote MD5: {remote_md5}")
    print(f"Local MD5:  {local_md5}")
    
    if remote_md5 == local_md5:
        print("Files match!")
    else:
        print("Files DIFFERENT!")
