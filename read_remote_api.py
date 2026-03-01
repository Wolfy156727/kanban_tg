import paramiko

hostname = "195.43.142.246"
username = "root"
password = "vsigAP5Ns7"

def read_api():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    stdin, stdout, stderr = client.exec_command("grep -E 'HTMLResponse|templates.TemplateResponse|miniappkanban' /opt/gq-logistics/app/miniapp_api.py")
    print(stdout.read().decode('utf-8', errors='replace'))
    
    client.close()

if __name__ == "__main__":
    read_api()
