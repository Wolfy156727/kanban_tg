import paramiko

hostname = "195.43.142.246"
username = "root"
password = "wEK2O3tnN1"

def check_css():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    # Find the css file in dist
    stdin, stdout, stderr = client.exec_command("ls /root/tg-task/frontend/dist/assets/*.css")
    css_files = stdout.read().decode('utf-8').strip().split('\n')
    
    for css_file in css_files:
        print(f"--- Content of {css_file} (first 500 chars) ---")
        stdin, stdout, stderr = client.exec_command(f"head -c 500 {css_file}")
        print(stdout.read().decode('utf-8'))
        print("\n--- Size ---")
        stdin, stdout, stderr = client.exec_command(f"du -h {css_file}")
        print(stdout.read().decode('utf-8'))
    
    client.close()

if __name__ == "__main__":
    check_css()
