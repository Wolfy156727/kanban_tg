import paramiko
import os

hostname = "195.43.142.246"
username = "root"
password = "UsDc71gP4l" # Using the new password provided by the user

def upload_deploy():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    sftp = client.open_sftp()
    print("Uploading deploy.zip...")
    sftp.put("deploy.zip", "/root/deploy.zip")
    sftp.close()
    
    client.close()
    print("Upload complete.")

if __name__ == "__main__":
    upload_deploy()
