#!/usr/bin/env python3
import os
import sys
import tarfile
import tempfile
import shutil

# Simple pure-Python debian package builder (.deb is an ar archive containing debian-binary, control.tar.gz, data.tar.gz)

def make_ar_header(filename, size):
    # ar format: 16 char name, 12 char mtime, 6 char uid, 6 char gid, 8 char mode, 10 char size, 2 char trailer "\x60\n"
    name = (filename + "/").ljust(16)
    mtime = str(0).ljust(12)
    uid = str(0).ljust(6)
    gid = str(0).ljust(6)
    mode = "100644".ljust(8)
    s = str(size).ljust(10)
    trailer = b"\x60\n"
    return (name + mtime + uid + gid + mode + s).encode("latin1") + trailer

def build_deb(root_dir, output_deb):
    # root_dir has DEBIAN/ and arbitrary filesystem paths (e.g. usr/...)
    debian_dir = os.path.join(root_dir, "DEBIAN")
    if not os.path.isdir(debian_dir):
        print(f"Error: {debian_dir} does not exist.")
        sys.exit(1)

    with tempfile.TemporaryDirectory() as tmpdir:
        control_tar_gz = os.path.join(tmpdir, "control.tar.gz")
        data_tar_gz = os.path.join(tmpdir, "data.tar.gz")

        # Create control.tar.gz (permissions for postinst/prerm should be 0755, control 0644)
        with tarfile.open(control_tar_gz, "w:gz") as tar:
            for item in sorted(os.listdir(debian_dir)):
                path = os.path.join(debian_dir, item)
                arcname = f"./{item}"
                ti = tar.gettarinfo(path, arcname=arcname)
                ti.uid = 0
                ti.gid = 0
                ti.uname = "root"
                ti.gname = "root"
                if item in ["postinst", "prerm", "postrm", "preinst"]:
                    ti.mode = 0o755
                else:
                    ti.mode = 0o644
                with open(path, "rb") as f:
                    tar.addfile(ti, f)

        # Create data.tar.gz from everything except DEBIAN/
        with tarfile.open(data_tar_gz, "w:gz") as tar:
            for item in sorted(os.listdir(root_dir)):
                if item == "DEBIAN":
                    continue
                path = os.path.join(root_dir, item)
                for root, dirs, files in os.walk(path):
                    rel_root = os.path.relpath(root, root_dir)
                    dir_arcname = f"./{rel_root}"
                    dti = tar.gettarinfo(root, arcname=dir_arcname)
                    dti.uid = 0
                    dti.gid = 0
                    dti.uname = "root"
                    dti.gname = "root"
                    tar.addfile(dti)
                    for f in sorted(files):
                        file_path = os.path.join(root, f)
                        rel_path = os.path.relpath(file_path, root_dir)
                        arcname = f"./{rel_path}"
                        ti = tar.gettarinfo(file_path, arcname=arcname)
                        ti.uid = 0
                        ti.gid = 0
                        ti.uname = "root"
                        ti.gname = "root"
                        with open(file_path, "rb") as fh:
                            tar.addfile(ti, fh)

        debian_binary = b"2.0\n"

        # Pack into .deb (ar archive)
        os.makedirs(os.path.dirname(os.path.abspath(output_deb)), exist_ok=True)
        with open(output_deb, "wb") as deb:
            deb.write(b"!<arch>\n")

            # 1. debian-binary
            deb.write(make_ar_header("debian-binary", len(debian_binary)))
            deb.write(debian_binary)
            if len(debian_binary) % 2 != 0:
                deb.write(b"\n")

            # 2. control.tar.gz
            ctrl_size = os.path.getsize(control_tar_gz)
            deb.write(make_ar_header("control.tar.gz", ctrl_size))
            with open(control_tar_gz, "rb") as f:
                deb.write(f.read())
            if ctrl_size % 2 != 0:
                deb.write(b"\n")

            # 3. data.tar.gz
            data_size = os.path.getsize(data_tar_gz)
            deb.write(make_ar_header("data.tar.gz", data_size))
            with open(data_tar_gz, "rb") as f:
                deb.write(f.read())
            if data_size % 2 != 0:
                deb.write(b"\n")

    print(f"Created {output_deb} successfully.")

if __name__ == "__main__":
    if len(sys.argv) < 3:
        print(f"Usage: {sys.argv[0]} <root_dir> <output.deb>")
        sys.exit(1)
    build_deb(sys.argv[1], sys.argv[2])
