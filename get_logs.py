import paramiko
import sys

hostname = "195.43.142.246"
username = "root"
password = "0DAjze8ynl"

def get_logs():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    try:
        client.connect(hostname, username=username, password=password)
        stdin, stdout, stderr = client.exec_command("pm2 logs tg-task --lines 100 --nostream")
        output = stdout.read().decode('utf-8', errors='replace')
        error_output = stderr.read().decode('utf-8', errors='replace')
        print(output.encode('ascii', 'ignore').decode('ascii'))
        print(error_output.encode('ascii', 'ignore').decode('ascii'))
        client.close()
    except Exception as e:
        print(f"Failed to connect: {e}")

if __name__ == "__main__":
    get_logs()
